-- Tarik pesanan manual: Owner atau Super Admin meminta daftar pesanan dalam rentang waktu
-- dari API marketplace. Setiap pesanan yang ditemukan masuk ke antrean event yang sama
-- dengan webhook sehingga detail dan penyimpanannya mengikuti alur yang sudah ada.

create table wms_private.order_pull_jobs (
  store_id uuid primary key references wms_private.marketplace_store_links (store_id) on delete cascade,
  window_from timestamptz not null,
  window_to timestamptz not null,
  cursor text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0,
  found_orders integer not null default 0,
  requested_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  claim_id uuid,
  lease_until timestamptz,
  finished_at timestamptz,
  last_error text,
  check (window_from < window_to)
);
create index order_pull_due_idx on wms_private.order_pull_jobs (available_at, store_id)
  where status in ('pending', 'processing');

create function public.request_order_pull(p_store_id uuid, p_days integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  queued boolean;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'super_admin')) then
    raise insufficient_privilege using message = 'Order pull access is required';
  end if;
  -- Shopee membatasi rentang get_order_list hingga 15 hari.
  if p_days is null or p_days not between 1 and 15 then
    raise invalid_parameter_value using message = 'Select between one and fifteen days';
  end if;
  if not exists (select 1 from wms_private.marketplace_store_links where store_id = p_store_id) then
    raise no_data_found using message = 'Marketplace store is not linked';
  end if;

  with requested as (
    insert into wms_private.order_pull_jobs (store_id, window_from, window_to)
      values (p_store_id, now() - make_interval(days => p_days), now())
    on conflict (store_id) do update set
      window_from = excluded.window_from, window_to = excluded.window_to, cursor = null,
      status = 'pending', attempts = 0, found_orders = 0, requested_at = now(), available_at = now(),
      claim_id = null, lease_until = null, finished_at = null, last_error = null
      where order_pull_jobs.status in ('completed', 'failed')
    returning 1
  ) select exists (select 1 from requested) into queued;
  return queued;
end;
$$;

create function public.order_pull_status()
returns table(
  store_id uuid, status text, window_from timestamptz, window_to timestamptz,
  found_orders integer, requested_at timestamptz, finished_at timestamptz, last_error text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'super_admin')) then
    raise insufficient_privilege using message = 'Order pull access is required';
  end if;
  return query select j.store_id, j.status, j.window_from, j.window_to, j.found_orders,
    j.requested_at, j.finished_at, j.last_error
    from wms_private.order_pull_jobs j;
end;
$$;

create function public.claim_order_pull_job()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.order_pull_jobs%rowtype;
begin
  -- Slot yang sama dengan event dan katalog menjaga token dari dua refresh bersamaan.
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.marketplace_events where status = 'processing' and lease_until > now())
    or exists (select 1 from wms_private.catalog_sync_jobs where status = 'processing' and lease_until > now())
    or exists (select 1 from wms_private.order_pull_jobs where status = 'processing' and lease_until > now())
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

create function public.complete_order_pull_page(
  p_store_id uuid, p_claim_id uuid, p_order_ids text[], p_next_cursor text
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.order_pull_jobs%rowtype;
  added integer;
begin
  select * into job from wms_private.order_pull_jobs
    where store_id = p_store_id and claim_id = p_claim_id and status = 'processing' and lease_until > now()
    for update;
  if not found then return false; end if;
  if p_next_cursor is not null and p_next_cursor = job.cursor then
    raise invalid_parameter_value using message = 'Order paging did not advance';
  end if;

  -- Kunci per permintaan: tarik ulang memproses pesanan lagi, halaman yang diulang tidak.
  with queued as (
    insert into wms_private.marketplace_events (store_id, external_order_id, delivery_key)
      select distinct p_store_id, order_id,
        'pull:' || extract(epoch from job.requested_at)::bigint || ':' || order_id
      from unnest(coalesce(p_order_ids, array[]::text[])) as ids(order_id)
    on conflict (store_id, delivery_key) do nothing
    returning 1
  ) select count(*)::integer into added from queued;

  update wms_private.order_pull_jobs set
    status = case when p_next_cursor is null then 'completed' else 'pending' end,
    cursor = p_next_cursor, found_orders = found_orders + added, attempts = 0, available_at = now(),
    claim_id = null, lease_until = null, last_error = null,
    finished_at = case when p_next_cursor is null then now() else null end
    where store_id = p_store_id;
  return true;
end;
$$;

create function public.fail_order_pull_job(p_store_id uuid, p_claim_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update wms_private.order_pull_jobs set status = case when attempts >= 6 then 'failed' else 'pending' end,
    available_at = now() + make_interval(secs => least(1800, 15 * (4 ^ (attempts - 1))::integer)),
    finished_at = case when attempts >= 6 then now() else null end,
    claim_id = null, lease_until = null, last_error = p_reason
  where store_id = p_store_id and claim_id = p_claim_id and status = 'processing';
$$;

-- Event dan katalog menunggu selama tarik pesanan sedang memegang token toko.
create or replace function public.claim_marketplace_event()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.catalog_sync_jobs where status = 'processing' and lease_until > now())
    or exists (select 1 from wms_private.order_pull_jobs where status = 'processing' and lease_until > now())
  then return null; end if;
  return wms_private.claim_marketplace_event();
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
    or exists (select 1 from wms_private.catalog_sync_jobs where status = 'processing' and lease_until > now())
    or exists (select 1 from wms_private.order_pull_jobs where status = 'processing' and lease_until > now())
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

revoke all on function public.request_order_pull(uuid, integer), public.order_pull_status(),
  public.claim_order_pull_job(), public.complete_order_pull_page(uuid, uuid, text[], text),
  public.fail_order_pull_job(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.request_order_pull(uuid, integer), public.order_pull_status() to authenticated;
grant execute on function public.claim_order_pull_job(), public.complete_order_pull_page(uuid, uuid, text[], text),
  public.fail_order_pull_job(uuid, uuid, text) to service_role;
