-- WMS-035: data daftar ambil barang dan daftar potong untuk dicetak A4.
begin;

-- Pesanan siap dipacking, batas kirim terdekat lebih dulu.
create function public.get_picking_list()
returns table (
  id uuid, external_order_id text, store_name text, platform public.marketplace_platform, ordered_at timestamptz,
  ship_by timestamptz, due_status text, buyer_message text, shipping_carrier text, tracking_numbers text[],
  items jsonb, seller_items jsonb, combined_orders jsonb
)
language sql stable security definer set search_path = '' as $$
  with ready as materialized (
    select r.order_id from wms_private.packing_readiness() r where wms_private.has_warehouse_access() and r.ready
  )
  select o.id, o.external_order_id, s.display_name, s.platform, o.ordered_at, o.ship_by,
    wms_private.due_status(o.ship_by, wms_private.order_status_group(s.platform, o.source_status, false), now()),
    nullif(btrim(o.buyer_message), ''), o.shipping_carrier,
    array(
      select distinct p.package->>'trackingNumber' from jsonb_array_elements(o.packages) as p(package)
      where nullif(p.package->>'trackingNumber', '') is not null order by 1
    ),
    (
      select jsonb_agg(jsonb_build_object('sku', l.sku, 'product', l.product, 'quantity', l.quantity) order by l.product, l.sku)
      from wms_private.warehouse_lines(o.work_items) l
    ),
    wms_private.seller_items(o.id, o.work_items), wms_private.combined_orders(o.id)
  from ready r
  join public.orders o on o.id = r.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ship_by nulls last, o.ordered_at, o.id;
$$;

-- Antrian potong digabung per SKU sesuai ADR-013. Barang yang sudah dipotong tidak ikut.
create function public.get_cutting_list()
returns table (sku text, display_name text, to_cut integer, ship_by timestamptz, due_status text, orders jsonb)
language sql stable security definer set search_path = '' as $$
  select a.sku, min(m.display_name), sum(a.to_cut)::integer, min(o.ship_by),
    wms_private.due_status(min(o.ship_by), 'ready', now()),
    jsonb_agg(jsonb_build_object('externalOrderId', o.external_order_id, 'storeName', s.display_name, 'quantity', a.to_cut)
      order by o.ship_by nulls last, o.ordered_at, o.id)
  from wms_private.pipeline_allocation() a
  join public.orders o on o.id = a.order_id
  join public.marketplace_stores s on s.id = o.store_id
  join public.master_products m on m.sku = a.sku
  where wms_private.has_warehouse_access() and a.to_cut > 0
  group by a.sku
  order by min(m.display_name), a.sku;
$$;

revoke all on function public.get_picking_list(), public.get_cutting_list() from public, anon, authenticated;
grant execute on function public.get_picking_list(), public.get_cutting_list() to authenticated;

commit;
