-- WMS-042: data retur dari API marketplace dan pantauan paket yang belum kembali ke gudang.
begin;

-- Status asli penyedia disimpan apa adanya. stage adalah pembacaannya menurut dokumentasi penyedia (ADR-031).
create table public.marketplace_returns (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.marketplace_stores (id),
  external_return_id text not null,
  external_order_id text not null,
  source_status text not null,
  needs_goods boolean not null,
  -- Paketnya sudah di tangan kurir saat retur diajukan, misalnya pembeli menolak paket di tempat.
  with_courier boolean not null,
  -- Shopee memeriksa barangnya di gudang mereka sebelum dikirim ke penjual.
  via_marketplace boolean not null default false,
  logistics_status text,
  logistics_updated_at timestamptz,
  tracking_number text,
  carrier text,
  reason text,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  requested_at timestamptz not null,
  source_updated_at timestamptz not null,
  respond_by timestamptz,
  stage text not null check (stage in ('request', 'transit', 'delivered', 'refunded', 'lost', 'closed', 'no_goods')),
  stage_since timestamptz not null,
  shipped_at timestamptz,
  tracked_at timestamptz,
  synced_at timestamptz not null default now(),
  unique (store_id, external_return_id)
);
create index marketplace_returns_order_idx on public.marketplace_returns (store_id, external_order_id);
create index marketplace_returns_tracking_idx on public.marketplace_returns (tracking_number);

alter table public.order_returns add column marketplace_return_id uuid references public.marketplace_returns (id);
create index order_returns_marketplace_idx on public.order_returns (marketplace_return_id);

-- Kasus yang selesai tanpa barang kembali, misalnya ganti rugi sudah dibayar.
create table public.return_case_closures (
  id uuid primary key default gen_random_uuid(),
  marketplace_return_id uuid unique references public.marketplace_returns (id) on delete cascade,
  order_id uuid unique references public.orders (id) on delete cascade,
  note text not null check (char_length(note) between 3 and 200),
  closed_by uuid not null references public.profiles (id),
  closed_at timestamptz not null default now(),
  check (num_nonnulls(marketplace_return_id, order_id) = 1)
);

alter table public.marketplace_returns enable row level security;
alter table public.return_case_closures enable row level security;
revoke all on public.marketplace_returns, public.return_case_closures from public, anon, authenticated;

-- Panggilan ke Shopee ditunda sampai peringatan keamanannya jelas. Dinyalakan lewat migrasi tersendiri.
create table wms_private.return_sync_platforms (
  platform public.marketplace_platform primary key,
  enabled boolean not null
);
insert into wms_private.return_sync_platforms values ('tiktok', true), ('shopee', false);

create table wms_private.return_sync_jobs (
  store_id uuid primary key references wms_private.marketplace_store_links (store_id) on delete cascade,
  status text not null default 'completed' check (status in ('pending', 'processing', 'completed', 'failed')),
  -- list membaca daftar retur, track membaca posisi paket yang masih berjalan.
  phase text not null default 'list' check (phase in ('list', 'track')),
  window_from timestamptz,
  window_to timestamptz,
  cursor text,
  synced_until timestamptz,
  attempts integer not null default 0,
  requested_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  claim_id uuid,
  lease_until timestamptz,
  last_success_at timestamptz,
  last_error text
);

create function wms_private.return_stage(
  p_platform public.marketplace_platform, p_status text, p_needs_goods boolean, p_with_courier boolean,
  p_via_marketplace boolean, p_logistics_status text
)
returns text language sql immutable set search_path = '' as $$
  select case
    when not p_needs_goods then 'no_goods'
    when p_platform = 'tiktok' then case upper(p_status)
      when 'BUYER_SHIPPED_ITEM' then 'transit'
      -- Penjual sudah memeriksa barangnya lalu menolak.
      when 'REJECT_RECEIVE_PACKAGE' then 'delivered'
      when 'RETURN_OR_REFUND_REQUEST_SUCCESS' then 'refunded'
      when 'RETURN_OR_REFUND_REQUEST_COMPLETE' then 'refunded'
      when 'REPLACEMENT_REQUEST_REFUND_SUCCESS' then 'refunded'
      when 'REPLACEMENT_REQUEST_COMPLETE' then 'refunded'
      when 'REFUND_OR_RETURN_REQUEST_REJECT' then 'closed'
      when 'RETURN_OR_REFUND_REQUEST_CANCEL' then 'closed'
      when 'REPLACEMENT_REQUEST_REJECT' then 'closed'
      when 'REPLACEMENT_REQUEST_CANCEL' then 'closed'
      else 'request'
    end
    when upper(p_logistics_status) in ('LOGISTICS_LOST', 'LOGISTICS_DELIVERY_FAILED') then 'lost'
    when upper(p_logistics_status) = 'LOGISTICS_DELIVERY_DONE' then case when p_via_marketplace then 'transit' else 'delivered' end
    when upper(p_logistics_status) = 'LOGISTICS_PICKUP_DONE' then 'transit'
    when upper(p_status) = 'CANCELLED' then 'closed'
    when p_with_courier and upper(p_status) in ('ACCEPTED', 'PROCESSING', 'CLOSED') then 'transit'
    when upper(p_status) = 'CLOSED' then 'closed'
    else 'request'
  end;
$$;

-- Resi retur membuktikan paketnya pernah dikirim walau tidak dipacking lewat WMS.
create or replace function wms_private.order_left_warehouse(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select wms_private.has_left_warehouse(s.platform, o.source_status,
      exists (select 1 from public.order_packings p where p.order_id = o.id))
    or exists (
      select 1 from public.marketplace_returns r
      where r.store_id = o.store_id and r.external_order_id = o.external_order_id
        and r.stage in ('transit', 'delivered', 'refunded', 'lost')
    )
  from public.orders o join public.marketplace_stores s on s.id = o.store_id where o.id = p_order_id;
$$;

-- Sinkronisasi ---------------------------------------------------------------------------------

create function wms_private.other_sync_running()
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from wms_private.catalog_sync_jobs where status = 'processing' and lease_until > now())
    or exists (select 1 from wms_private.order_pull_jobs where status = 'processing' and lease_until > now())
    or exists (select 1 from wms_private.return_sync_jobs where status = 'processing' and lease_until > now());
$$;

create or replace function public.claim_marketplace_event()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if wms_private.other_sync_running() then return null; end if;
  return wms_private.claim_marketplace_event();
end;
$$;

create or replace function public.claim_order_pull_job()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.order_pull_jobs%rowtype;
begin
  -- Slot yang sama dengan event dan katalog menjaga token dari dua refresh bersamaan.
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.marketplace_events where status = 'processing' and lease_until > now())
    or wms_private.other_sync_running()
  then return null; end if;

  update wms_private.order_pull_jobs set status = 'failed', claim_id = null, lease_until = null,
    last_error = 'lease_expired', finished_at = now()
    where status = 'processing' and lease_until <= now() and attempts >= 6;

  select * into job from wms_private.order_pull_jobs
    where (status = 'pending' and available_at <= now()) or (status = 'processing' and lease_until <= now())
    order by available_at, store_id limit 1 for update;
  if not found then return null; end if;

  update wms_private.order_pull_jobs set status = 'processing', attempts = attempts + 1,
    claim_id = gen_random_uuid(), lease_until = now() + interval '90 seconds'
    where store_id = job.store_id returning * into job;

  return (select jsonb_build_object('storeId', job.store_id, 'claimId', job.claim_id,
    'windowFrom', job.window_from, 'windowTo', job.window_to, 'cursor', job.cursor,
    'requestedAt', job.requested_at, 'platform', s.platform, 'shopId', s.external_shop_id,
    'shopCipher', l.shop_cipher, 'authorizationId', a.id, 'accountId', a.external_account_id,
    'encryptedTokens', a.encrypted_tokens)
    from wms_private.marketplace_store_links l join public.marketplace_stores s on s.id = l.store_id
    join wms_private.marketplace_authorizations a on a.id = l.authorization_id where l.store_id = job.store_id);
end;
$$;

create or replace function public.claim_catalog_job()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.catalog_sync_jobs%rowtype;
begin
  -- Slot yang sama menjaga token akun dari dua refresh marketplace bersamaan.
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.marketplace_events where
    (status = 'processing' and lease_until > now()) or (status = 'pending' and available_at <= now()))
    or wms_private.other_sync_running()
  then return null; end if;

  update wms_private.catalog_sync_jobs set status = 'failed', claim_id = null, lease_until = null, last_error = 'lease_expired'
    where status = 'processing' and lease_until <= now() and attempts >= 6;

  select * into job from wms_private.catalog_sync_jobs
    where (status = 'pending' and available_at <= now()) or (status = 'processing' and lease_until <= now())
    order by available_at, store_id, product_id limit 1 for update;
  if not found then return null; end if;

  update wms_private.catalog_sync_jobs set status = 'processing', attempts = attempts + 1,
    claim_id = gen_random_uuid(), lease_until = now() + interval '90 seconds'
    where store_id = job.store_id and product_id = job.product_id returning * into job;

  return (select jsonb_build_object('storeId', job.store_id, 'productId', job.product_id,
    'cursor', job.cursor, 'claimId', job.claim_id, 'platform', s.platform, 'shopId', s.external_shop_id,
    'shopCipher', l.shop_cipher, 'authorizationId', a.id, 'accountId', a.external_account_id,
    'encryptedTokens', a.encrypted_tokens)
    from wms_private.marketplace_store_links l join public.marketplace_stores s on s.id = l.store_id
    join wms_private.marketplace_authorizations a on a.id = l.authorization_id where l.store_id = job.store_id);
end;
$$;

create function public.claim_return_sync_job()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.return_sync_jobs%rowtype;
begin
  -- Slot yang sama dengan event, katalog, dan tarik pesanan menjaga token dari dua refresh bersamaan.
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.marketplace_events where
      (status = 'processing' and lease_until > now()) or (status = 'pending' and available_at <= now()))
    or wms_private.other_sync_running()
  then return null; end if;

  insert into wms_private.return_sync_jobs (store_id)
  select l.store_id from wms_private.marketplace_store_links l
  on conflict do nothing;

  update wms_private.return_sync_jobs set status = 'failed', claim_id = null, lease_until = null,
    last_error = 'lease_expired', available_at = now() + interval '6 hours'
    where status = 'processing' and lease_until <= now() and attempts >= 6;

  select j.* into job from wms_private.return_sync_jobs j
    join public.marketplace_stores s on s.id = j.store_id
    join wms_private.return_sync_platforms p on p.platform = s.platform and p.enabled
    where (j.status <> 'processing' and j.available_at <= now()) or (j.status = 'processing' and j.lease_until <= now())
    order by j.available_at, j.store_id limit 1 for update of j;
  if not found then return null; end if;

  if job.status in ('completed', 'failed') then
    -- Putaran baru. Satu jam terakhir dibaca ulang agar perubahan di batas waktu tidak terlewat.
    -- Shopee membatasi satu rentang hingga 15 hari.
    job.window_from := coalesce(job.synced_until - interval '1 hour', now() - interval '45 days');
    update wms_private.return_sync_jobs set phase = 'list', cursor = null, attempts = 0, requested_at = now(),
      window_from = job.window_from, window_to = least(now(), job.window_from + interval '15 days')
      where store_id = job.store_id;
  end if;
  update wms_private.return_sync_jobs set status = 'processing', attempts = attempts + 1,
    claim_id = gen_random_uuid(), lease_until = now() + interval '90 seconds'
    where store_id = job.store_id returning * into job;

  return (select jsonb_build_object('storeId', job.store_id, 'claimId', job.claim_id, 'phase', job.phase,
    'windowFrom', job.window_from, 'windowTo', job.window_to, 'cursor', job.cursor,
    'returnIds', case when job.phase = 'track' then wms_private.returns_to_track(job.store_id, job.requested_at) else '[]'::jsonb end,
    'platform', s.platform, 'shopId', s.external_shop_id, 'shopCipher', l.shop_cipher,
    'authorizationId', a.id, 'accountId', a.external_account_id, 'encryptedTokens', a.encrypted_tokens)
    from wms_private.marketplace_store_links l join public.marketplace_stores s on s.id = l.store_id
    join wms_private.marketplace_authorizations a on a.id = l.authorization_id where l.store_id = job.store_id);
end;
$$;

-- Posisi paket bisa berubah tanpa mengubah waktu returnya, jadi retur yang masih berjalan dibaca tersendiri.
-- Hanya Shopee yang menyediakan posisi paket. Setelah 60 hari kasusnya tidak dibaca lagi.
create function wms_private.returns_to_track(p_store_id uuid, p_since timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(t.external_return_id), '[]'::jsonb) from (
    select r.external_return_id from public.marketplace_returns r
    join public.marketplace_stores s on s.id = r.store_id and s.platform = 'shopee'
    where r.store_id = p_store_id and r.stage in ('request', 'transit')
      and (r.tracked_at is null or r.tracked_at < p_since)
      and r.requested_at > now() - interval '60 days'
    order by r.tracked_at nulls first, r.id limit 10
  ) t;
$$;

create function wms_private.finish_return_sync_step(p_store_id uuid, p_next_cursor text)
returns void language plpgsql set search_path = '' as $$
begin
  update wms_private.return_sync_jobs j set
    status = case when p_next_cursor is not null or t.tracking then 'pending' else 'completed' end,
    phase = case when p_next_cursor is null and t.tracking then 'track' else j.phase end,
    cursor = p_next_cursor, attempts = 0, claim_id = null, lease_until = null, last_error = null,
    synced_until = case when p_next_cursor is null then j.window_to else j.synced_until end,
    last_success_at = case when p_next_cursor is null then now() else j.last_success_at end,
    -- Rentang yang belum sampai hari ini langsung dilanjutkan.
    available_at = case when p_next_cursor is not null or t.tracking or j.window_to < j.requested_at then now()
      else now() + interval '1 hour' end
  from (select wms_private.returns_to_track(p_store_id, requested_at) <> '[]'::jsonb as tracking
    from wms_private.return_sync_jobs where store_id = p_store_id) t
  where j.store_id = p_store_id;
end;
$$;

-- p_returns: [{id, orderId, status, needsGoods, withCourier, viaMarketplace, trackingNumber, carrier, reason,
--   items, requestedAt, updatedAt, respondBy}]
create function public.complete_return_sync_page(p_store_id uuid, p_claim_id uuid, p_returns jsonb, p_next_cursor text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.return_sync_jobs%rowtype;
  v_platform public.marketplace_platform;
begin
  select * into job from wms_private.return_sync_jobs
    where store_id = p_store_id and claim_id = p_claim_id and status = 'processing' and phase = 'list' and lease_until > now()
    for update;
  if not found then return false; end if;
  if p_next_cursor is not null and p_next_cursor = job.cursor then
    raise invalid_parameter_value using message = 'Return paging did not advance';
  end if;
  select platform into v_platform from public.marketplace_stores where id = p_store_id;

  insert into public.marketplace_returns as r (store_id, external_return_id, external_order_id, source_status, needs_goods,
    with_courier, via_marketplace, tracking_number, carrier, reason, items, requested_at, source_updated_at, respond_by,
    stage, stage_since, shipped_at)
  select distinct on (e."id") p_store_id, e."id", e."orderId", e.status, e."needsGoods", e."withCourier", e."viaMarketplace",
    e."trackingNumber", e.carrier, e.reason, e.items, e."requestedAt", e."updatedAt", e."respondBy",
    g.stage, e."updatedAt", case when g.stage in ('transit', 'delivered', 'refunded', 'lost') then e."updatedAt" end
  from jsonb_to_recordset(p_returns) as e("id" text, "orderId" text, status text, "needsGoods" boolean, "withCourier" boolean,
    "viaMarketplace" boolean, "trackingNumber" text, carrier text, reason text, items jsonb,
    "requestedAt" timestamptz, "updatedAt" timestamptz, "respondBy" timestamptz)
  cross join lateral (select wms_private.return_stage(v_platform, e.status, e."needsGoods", e."withCourier", e."viaMarketplace", null) as stage) g
  order by e."id", e."updatedAt" desc
  on conflict (store_id, external_return_id) do update set
    source_status = excluded.source_status, needs_goods = excluded.needs_goods, with_courier = excluded.with_courier,
    via_marketplace = excluded.via_marketplace or r.via_marketplace,
    tracking_number = coalesce(excluded.tracking_number, r.tracking_number), carrier = coalesce(excluded.carrier, r.carrier),
    reason = excluded.reason, items = excluded.items, source_updated_at = excluded.source_updated_at,
    respond_by = excluded.respond_by, synced_at = now()
    where r.source_updated_at <= excluded.source_updated_at;
  perform wms_private.refresh_return_stage(p_store_id);

  -- Pesanan lama yang belum pernah masuk WMS diambil agar barangnya bisa diperiksa.
  insert into wms_private.marketplace_events (store_id, external_order_id, delivery_key)
  select distinct on (r.external_order_id) p_store_id, r.external_order_id, 'return:' || r.external_order_id
  from public.marketplace_returns r
  where r.store_id = p_store_id and r.stage not in ('closed', 'no_goods')
    and r.external_return_id in (select e->>'id' from jsonb_array_elements(p_returns) e)
    and not exists (select 1 from public.orders o where o.store_id = r.store_id and o.external_order_id = r.external_order_id)
  on conflict (store_id, delivery_key) do nothing;

  perform wms_private.finish_return_sync_step(p_store_id, p_next_cursor);
  return true;
end;
$$;

-- stage_since dan shipped_at hanya berubah saat posisinya berubah.
create function wms_private.refresh_return_stage(p_store_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update public.marketplace_returns r set stage = g.stage, stage_since = least(now(), g.changed_at),
    shipped_at = case when g.stage in ('transit', 'delivered', 'refunded', 'lost') then coalesce(r.shipped_at, least(now(), g.changed_at)) end
  from (
    select x.id, greatest(x.source_updated_at, x.logistics_updated_at) as changed_at,
      wms_private.return_stage(s.platform, x.source_status, x.needs_goods, x.with_courier, x.via_marketplace, x.logistics_status) as stage
    from public.marketplace_returns x join public.marketplace_stores s on s.id = x.store_id
    where x.store_id = p_store_id
  ) g
  where g.id = r.id and g.stage <> r.stage;

  -- Barang yang sudah diterima sebelum data returnya masuk ikut ditautkan bila returnya hanya satu.
  update public.order_returns v set marketplace_return_id = m.id
  from (
    select o.id as order_id, (array_agg(r.id))[1] as id, min(r.requested_at) as requested_at
    from public.marketplace_returns r
    join public.orders o on o.store_id = r.store_id and o.external_order_id = r.external_order_id
    where r.store_id = p_store_id and r.stage not in ('closed', 'no_goods')
    group by o.id having count(*) = 1
  ) m
  where v.order_id = m.order_id and v.marketplace_return_id is null and v.cancelled_at is null
    and v.received_at >= m.requested_at;
end;
$$;

-- p_tracking: [{id, logisticsStatus, updatedAt, trackingNumber, carrier, viaMarketplace}]. Nilai kosong tidak menghapus data lama.
create function public.complete_return_tracking(p_store_id uuid, p_claim_id uuid, p_tracking jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from wms_private.return_sync_jobs
    where store_id = p_store_id and claim_id = p_claim_id and status = 'processing' and phase = 'track' and lease_until > now()
    for update;
  if not found then return false; end if;

  update public.marketplace_returns r set tracked_at = now(),
    logistics_status = coalesce(e."logisticsStatus", r.logistics_status),
    tracking_number = coalesce(e."trackingNumber", r.tracking_number), carrier = coalesce(e.carrier, r.carrier),
    via_marketplace = coalesce(e."viaMarketplace", r.via_marketplace),
    logistics_updated_at = coalesce(e."updatedAt", r.logistics_updated_at)
  from jsonb_to_recordset(p_tracking) as e("id" text, "logisticsStatus" text, "updatedAt" timestamptz,
    "trackingNumber" text, carrier text, "viaMarketplace" boolean)
  where r.store_id = p_store_id and r.external_return_id = e."id";
  perform wms_private.refresh_return_stage(p_store_id);
  perform wms_private.finish_return_sync_step(p_store_id, null);
  return true;
end;
$$;

create function public.fail_return_sync_job(p_store_id uuid, p_claim_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update wms_private.return_sync_jobs set status = case when attempts >= 6 then 'failed' else 'pending' end,
    available_at = now() + case when attempts >= 6 then interval '6 hours'
      else make_interval(secs => least(1800, 15 * (4 ^ (attempts - 1))::integer)) end,
    claim_id = null, lease_until = null, last_error = p_reason
  where store_id = p_store_id and claim_id = p_claim_id and status = 'processing';
$$;

-- Agar daftar kosong tidak dikira tidak ada retur.
create function public.get_return_sync_status()
returns table (store_id uuid, store_name text, platform public.marketplace_platform, enabled boolean, last_success_at timestamptz, last_error text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.display_name, s.platform, p.enabled, j.last_success_at, j.last_error
  from wms_private.marketplace_store_links l
  join public.marketplace_stores s on s.id = l.store_id
  join wms_private.return_sync_platforms p on p.platform = s.platform
  left join wms_private.return_sync_jobs j on j.store_id = l.store_id
  where wms_private.has_warehouse_access()
  order by s.platform, s.display_name, s.id;
$$;

-- Pantauan ------------------------------------------------------------------------------------

-- Satu baris per paket yang seharusnya kembali. Batas harinya usulan awal di ADR-031.
create function wms_private.return_cases()
returns table (
  marketplace_return_id uuid, order_id uuid, store_id uuid, external_order_id text, external_return_id text,
  tracking_number text, carrier text, source_status text, logistics_status text, stage text, reason text, items jsonb,
  requested_at timestamptz, shipped_at timestamptz, stage_since timestamptz, respond_by timestamptz,
  short_quantity integer, closure_note text, closed_by uuid, closed_at timestamptz, problem text, bucket text
)
language sql stable security definer set search_path = '' as $$
  with cases as (
    select r.id as marketplace_return_id, o.id as order_id, r.store_id, r.external_order_id, r.external_return_id,
      r.tracking_number, r.carrier, r.source_status, r.logistics_status, r.stage, r.reason, r.items,
      r.requested_at, r.shipped_at, r.stage_since, r.respond_by,
      exists (select 1 from public.order_returns v where v.marketplace_return_id = r.id and v.cancelled_at is null) as received,
      -- Kekurangan hanya bisa dihitung bila seluruh isi pesanan diajukan kembali.
      coalesce((select sum((e->>'quantity')::integer) from jsonb_array_elements(r.items) e), 0)
        >= coalesce((select sum((e->>'quantity')::integer) from jsonb_array_elements(o.items) e), 0) as whole_order
    from public.marketplace_returns r
    left join public.orders o on o.store_id = r.store_id and o.external_order_id = r.external_order_id
    where r.stage not in ('closed', 'no_goods')
    union all
    -- Batal setelah dipacking atau berstatus pengembalian, tetapi tidak punya data retur di marketplace.
    select null, o.id, o.store_id, o.external_order_id, null,
      o.packages->0->>'trackingNumber', o.shipping_carrier, o.source_status, null, 'sent_back', null, o.items,
      o.source_updated_at, o.source_updated_at, o.source_updated_at, null,
      exists (select 1 from public.order_returns v where v.order_id = o.id and v.cancelled_at is null), true
    from public.orders o
    join public.marketplace_stores s on s.id = o.store_id
    cross join lateral (select exists (select 1 from public.order_packings p where p.order_id = o.id) as packed) k
    where (
        wms_private.order_status_group(s.platform, o.source_status, k.packed) = 'returned'
        or (k.packed and wms_private.order_status_group(s.platform, o.source_status, k.packed) = 'cancelled')
      )
      and not exists (
        select 1 from public.marketplace_returns r
        where r.store_id = o.store_id and r.external_order_id = o.external_order_id and r.stage not in ('closed', 'no_goods')
      )
      and exists (select 1 from wms_private.returnable_lines(o.id))
  ),
  measured as (
    select c.*, case when c.received and c.whole_order then (
        select coalesce(sum(greatest(0, l.quantity - l.returned)), 0)::integer from wms_private.returnable_lines(c.order_id) l
      ) else 0 end as short_quantity,
      x.note, x.closed_by, x.closed_at
    from cases c
    left join public.return_case_closures x
      on x.marketplace_return_id = c.marketplace_return_id or (c.marketplace_return_id is null and x.order_id = c.order_id)
  ),
  judged as (
    select m.*, case
        when m.received then case when m.short_quantity > 0 then 'short' end
        when m.stage = 'lost' then 'lost'
        when m.stage = 'delivered' and m.stage_since < now() - interval '1 day' then 'not_scanned'
        when m.stage in ('transit', 'delivered', 'refunded') and m.respond_by between now() and now() + interval '2 days' then 'deadline'
        when m.shipped_at < now() - interval '14 days' then 'overdue'
      end as problem
    from measured m
  )
  select j.marketplace_return_id, j.order_id, j.store_id, j.external_order_id, j.external_return_id, j.tracking_number,
    j.carrier, j.source_status, j.logistics_status, j.stage, j.reason, j.items, j.requested_at, j.shipped_at, j.stage_since,
    j.respond_by, j.short_quantity, j.note, j.closed_by, j.closed_at, j.problem,
    case when j.closed_at is not null then 'closed' when j.problem is not null then 'missing'
      when j.received then 'received' when j.stage = 'request' then 'request' else 'transit' end
  from judged j;
$$;

create function public.get_return_case_counts()
returns table (missing integer, transit integer, request integer, closed integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where c.bucket = 'missing')::integer, count(*) filter (where c.bucket = 'transit')::integer,
    count(*) filter (where c.bucket = 'request')::integer, count(*) filter (where c.bucket = 'closed')::integer
  from wms_private.return_cases() c where wms_private.has_warehouse_access();
$$;

-- Yang paling lama ditunggu tampil dulu. Maksimal 21 baris.
create function public.get_return_cases(p_bucket text, p_offset integer default 0)
returns table (
  marketplace_return_id uuid, order_id uuid, external_order_id text, external_return_id text, store_name text,
  platform public.marketplace_platform, tracking_number text, carrier text, source_status text, logistics_status text,
  stage text, problem text, reason text, items jsonb, requested_at timestamptz, shipped_at timestamptz, stage_since timestamptz,
  respond_by timestamptz, short_quantity integer, closure_note text, closed_by_name text, closed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select c.marketplace_return_id, c.order_id, c.external_order_id, c.external_return_id, s.display_name, s.platform,
    c.tracking_number, c.carrier, c.source_status, c.logistics_status, c.stage, c.problem, c.reason, c.items, c.requested_at,
    c.shipped_at, c.stage_since, c.respond_by, c.short_quantity, c.closure_note, p.display_name, c.closed_at
  from wms_private.return_cases() c
  join public.marketplace_stores s on s.id = c.store_id
  left join public.profiles p on p.id = c.closed_by
  where wms_private.has_warehouse_access() and c.bucket = p_bucket and p_bucket in ('missing', 'transit', 'request', 'closed')
  order by c.closed_at desc nulls last, coalesce(c.shipped_at, c.requested_at), c.external_order_id, c.marketplace_return_id
  limit 21 offset greatest(0, coalesce(p_offset, 0));
$$;

create function public.close_return_case(p_marketplace_return_id uuid, p_order_id uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  if p_note is null or char_length(btrim(p_note)) not between 3 and 200 then
    raise check_violation using message = 'Closing note is required';
  end if;
  if not exists (
    select 1 from wms_private.return_cases() c where c.bucket in ('missing', 'transit')
      and c.marketplace_return_id is not distinct from p_marketplace_return_id
      and (p_marketplace_return_id is not null or c.order_id = p_order_id)
  ) then
    raise no_data_found using message = 'Return case was not found';
  end if;
  insert into public.return_case_closures (marketplace_return_id, order_id, note, closed_by)
  values (p_marketplace_return_id, case when p_marketplace_return_id is null then p_order_id end, btrim(p_note), (select auth.uid()))
  on conflict do nothing;
end;
$$;

create function public.reopen_return_case(p_marketplace_return_id uuid, p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  delete from public.return_case_closures
  where marketplace_return_id = p_marketplace_return_id or (p_marketplace_return_id is null and order_id = p_order_id);
end;
$$;

-- Penerimaan ----------------------------------------------------------------------------------

-- Pencarian sekarang juga mengenali resi retur dan nomor retur.
drop function public.find_return_orders(text);
create function public.find_return_orders(p_code text)
returns table (
  id uuid, external_order_id text, store_id uuid, store_name text, platform public.marketplace_platform,
  source_status text, status_group text, packed boolean, state text, items jsonb, marketplace_returns jsonb
)
language sql stable security definer set search_path = '' as $$
  with codes as (
    select distinct c.code
    from (select btrim(p_code) as raw) r
    cross join lateral (values (r.raw), (upper(r.raw))) as c(code)
    where wms_private.has_warehouse_access() and length(r.raw) between 4 and 100
  ),
  matched_returns as (
    select r.id, r.store_id, r.external_order_id from public.marketplace_returns r
    join codes c on r.tracking_number = c.code or r.external_return_id = c.code
  ),
  matched as (
    select o.id from public.orders o join codes c on o.external_order_id = c.code
    union
    select o.id from public.orders o join codes c
      on o.packages @> jsonb_build_array(jsonb_build_object('trackingNumber', c.code))
      or o.packages @> jsonb_build_array(jsonb_build_object('id', c.code))
    union
    select o.id from matched_returns r
    join public.orders o on o.store_id = r.store_id and o.external_order_id = r.external_order_id
  )
  select o.id, o.external_order_id, s.id, s.display_name, s.platform, o.source_status,
    wms_private.order_status_group(s.platform, o.source_status, k.packed), k.packed,
    case
      when not wms_private.order_left_warehouse(o.id) then 'not_shipped'
      when lines.items is null then 'no_items'
      when lines.left_quantity <= 0 then 'done'
      else 'open'
    end,
    coalesce(lines.items, '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'returnId', r.external_return_id, 'trackingNumber', r.tracking_number,
          'reason', r.reason, 'items', r.items, 'matched', r.id in (select m.id from matched_returns m),
          'received', exists (select 1 from public.order_returns v where v.marketplace_return_id = r.id and v.cancelled_at is null)
        ) order by r.requested_at, r.id)
      from public.marketplace_returns r
      where r.store_id = o.store_id and r.external_order_id = o.external_order_id and r.stage not in ('closed', 'no_goods')
    ), '[]'::jsonb)
  from matched
  join public.orders o on o.id = matched.id
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (select exists (select 1 from public.order_packings p where p.order_id = o.id) as packed) k
  left join lateral (
    select jsonb_agg(jsonb_build_object(
        'key', l.item_key, 'bySeller', l.by_seller, 'sku', l.sku, 'product', l.product, 'variant', l.variant,
        'imageUrl', l.image_url, 'quantity', l.quantity, 'returned', l.returned
      ) order by l.by_seller, l.product, l.item_key) as items,
      sum(greatest(0, l.quantity - l.returned)) as left_quantity
    from wms_private.returnable_lines(o.id) l
  ) lines on true
  order by o.ordered_at, o.id;
$$;

-- Satu-satunya jalan menerima retur dari aplikasi. Penerimaan ditautkan ke retur marketplace agar
-- retur kedua pada pesanan yang sama tidak ikut dianggap sampai.
create function public.receive_order_return(p_order_id uuid, p_reason text, p_items jsonb, p_marketplace_return_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_open uuid[];
  v_all uuid[];
  v_target uuid := p_marketplace_return_id;
begin
  v_id := public.record_order_return(p_order_id, p_reason, p_items);

  select coalesce(array_agg(r.id), '{}'), coalesce(array_agg(r.id) filter (where not exists (
      select 1 from public.order_returns v where v.marketplace_return_id = r.id and v.cancelled_at is null)), '{}')
    into v_all, v_open
  from public.marketplace_returns r
  join public.orders o on o.store_id = r.store_id and o.external_order_id = r.external_order_id
  where o.id = p_order_id and r.stage not in ('closed', 'no_goods');
  if v_target is null then
    if cardinality(v_open) > 1 then
      raise check_violation using message = 'Choose the marketplace return';
    end if;
    v_target := coalesce(v_open[1], case when cardinality(v_all) = 1 then v_all[1] end);
  elsif v_target <> all (v_all) then
    raise no_data_found using message = 'Marketplace return was not found';
  end if;
  update public.order_returns set marketplace_return_id = v_target where id = v_id;
  -- Barang yang akhirnya sampai membuka lagi kasus yang sudah ditutup.
  delete from public.return_case_closures where marketplace_return_id = v_target or (v_target is null and order_id = p_order_id);
  return v_id;
end;
$$;
revoke all on function public.record_order_return(uuid, text, jsonb) from authenticated;

revoke all on function wms_private.return_stage(public.marketplace_platform, text, boolean, boolean, boolean, text),
  wms_private.other_sync_running(), wms_private.returns_to_track(uuid, timestamptz),
  wms_private.finish_return_sync_step(uuid, text), wms_private.refresh_return_stage(uuid), wms_private.return_cases(),
  public.claim_return_sync_job(), public.complete_return_sync_page(uuid, uuid, jsonb, text),
  public.complete_return_tracking(uuid, uuid, jsonb), public.fail_return_sync_job(uuid, uuid, text),
  public.get_return_sync_status(), public.get_return_case_counts(), public.get_return_cases(text, integer),
  public.close_return_case(uuid, uuid, text), public.reopen_return_case(uuid, uuid), public.find_return_orders(text),
  public.receive_order_return(uuid, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.claim_return_sync_job(), public.complete_return_sync_page(uuid, uuid, jsonb, text),
  public.complete_return_tracking(uuid, uuid, jsonb), public.fail_return_sync_job(uuid, uuid, text) to service_role;
grant execute on function public.get_return_sync_status(), public.get_return_case_counts(),
  public.get_return_cases(text, integer), public.close_return_case(uuid, uuid, text),
  public.reopen_return_case(uuid, uuid), public.find_return_orders(text),
  public.receive_order_return(uuid, text, jsonb, uuid) to authenticated;

commit;
