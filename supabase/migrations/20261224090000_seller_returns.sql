-- WMS-042: seller memantau retur tokonya sendiri. Hanya membaca, tanpa nama petugas gudang.
begin;

create function public.get_seller_return_counts()
returns table (missing integer, transit integer, request integer, closed integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where c.bucket = 'missing')::integer, count(*) filter (where c.bucket = 'transit')::integer,
    count(*) filter (where c.bucket = 'request')::integer, count(*) filter (where c.bucket = 'closed')::integer
  from wms_private.return_cases() c where wms_private.owns_store(c.store_id);
$$;

-- Urutan dan batas halamannya sama dengan get_return_cases.
create function public.get_seller_return_cases(p_bucket text, p_offset integer default 0)
returns table (
  marketplace_return_id uuid, order_id uuid, external_order_id text, external_return_id text, store_name text,
  platform public.marketplace_platform, tracking_number text, carrier text, source_status text, logistics_status text,
  stage text, problem text, reason text, items jsonb, requested_at timestamptz, shipped_at timestamptz, stage_since timestamptz,
  respond_by timestamptz, short_quantity integer, closure_note text, closed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select c.marketplace_return_id, c.order_id, c.external_order_id, c.external_return_id, s.display_name, s.platform,
    c.tracking_number, c.carrier, c.source_status, c.logistics_status, c.stage, c.problem, c.reason, c.items, c.requested_at,
    c.shipped_at, c.stage_since, c.respond_by, c.short_quantity, c.closure_note, c.closed_at
  from wms_private.return_cases() c
  join public.marketplace_stores s on s.id = c.store_id
  where wms_private.owns_store(c.store_id) and c.bucket = p_bucket and p_bucket in ('missing', 'transit', 'request', 'closed')
  order by c.closed_at desc nulls last, coalesce(c.shipped_at, c.requested_at), c.external_order_id, c.marketplace_return_id
  limit 21 offset greatest(0, coalesce(p_offset, 0));
$$;

-- Penerimaan yang dibatalkan adalah salah catat gudang, jadi tidak ditampilkan.
create function public.get_seller_received_returns(p_offset integer default 0)
returns table (
  id uuid, order_id uuid, external_order_id text, store_name text, platform public.marketplace_platform,
  reason text, received_at timestamptz, items jsonb
)
language sql stable security definer set search_path = '' as $$
  select r.id, o.id, o.external_order_id, s.display_name, s.platform, r.reason, r.received_at,
    (select jsonb_agg(jsonb_build_object(
        'key', i.item_key, 'bySeller', i.by_seller, 'sku', i.sku, 'product', i.product,
        'good', i.good, 'repair', i.repair, 'damaged', i.damaged, 'note', i.note
      ) order by i.by_seller, i.product, i.item_key)
      from public.order_return_items i where i.return_id = r.id)
  from public.order_returns r
  join public.orders o on o.id = r.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where wms_private.owns_store(o.store_id) and r.cancelled_at is null
  order by r.received_at desc, r.id
  limit 21 offset greatest(0, coalesce(p_offset, 0));
$$;

-- Rincian galat hanya untuk gudang. Seller cukup tahu datanya belum lengkap.
create function public.get_seller_return_sync_status()
returns table (store_id uuid, store_name text, platform public.marketplace_platform, enabled boolean, last_success_at timestamptz, failed boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.display_name, s.platform, p.enabled, j.last_success_at, j.last_error is not null
  from wms_private.marketplace_store_links l
  join public.marketplace_stores s on s.id = l.store_id
  join wms_private.return_sync_platforms p on p.platform = s.platform
  left join wms_private.return_sync_jobs j on j.store_id = l.store_id
  where wms_private.owns_store(s.id)
  order by s.platform, s.display_name, s.id;
$$;

revoke all on function public.get_seller_return_counts(),
  public.get_seller_return_cases(text, integer), public.get_seller_received_returns(integer),
  public.get_seller_return_sync_status() from public, anon, authenticated;
grant execute on function public.get_seller_return_counts(), public.get_seller_return_cases(text, integer),
  public.get_seller_received_returns(integer), public.get_seller_return_sync_status() to authenticated;

commit;
