-- WMS-033: pisahkan pesanan siap dan belum siap di Antrian Packing. Pembagian stok ADR-011 tidak berubah.
begin;

-- goods_ready = semua barang pesanan ini ada. ready = pesanan lain di paket yang sama juga lengkap.
create function wms_private.packing_readiness()
returns table (order_id uuid, ordered_at timestamptz, goods_ready boolean, ready boolean)
language sql stable security definer set search_path = '' as $$
  with stocked as materialized (
    select a.order_id, bool_and(a.from_rak >= a.quantity) as complete
    from wms_private.pipeline_allocation() a
    group by a.order_id
  ),
  goods as materialized (
    select o.id, o.store_id, o.ordered_at, o.packages,
      s.complete and not exists (
        select 1 from wms_private.seller_lines(o.work_items) l
        left join public.order_seller_receipts r on r.order_id = o.id and r.item_key = l.item_key
        where coalesce(r.quantity, 0) < l.quantity
      ) as complete
    from stocked s join public.orders o on o.id = s.order_id
  ),
  incomplete_packages as (
    select distinct g.store_id, p.package->'id' as package_id
    from goods g cross join lateral jsonb_array_elements(g.packages) as p(package)
    where not g.complete and p.package->'id' is not null
  )
  select g.id, g.ordered_at, g.complete,
    g.complete and not exists (
      select 1 from jsonb_array_elements(g.packages) as p(package)
      join incomplete_packages i on i.store_id = g.store_id and i.package_id = p.package->'id'
    )
  from goods g;
$$;

drop function public.get_packing_queue(integer);
-- p_view: 'ready' = siap dipacking, 'not_ready' = belum siap, selain itu semua.
create function public.get_packing_queue(p_offset integer default 0, p_view text default 'all')
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, store_name text,
  platform public.marketplace_platform, items jsonb, short_quantity integer, combined_orders jsonb,
  seller_items jsonb, ready boolean
)
language sql stable security definer set search_path = '' as $$
  with queue as materialized (
    select r.order_id, r.ready
    from wms_private.packing_readiness() r
    where wms_private.has_warehouse_access()
      and case p_view when 'ready' then r.ready when 'not_ready' then not r.ready else true end
    order by r.ordered_at, r.order_id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  ),
  lines as materialized (
    select a.order_id,
      jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
        'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.sku) as items,
      sum(a.quantity - a.from_rak)::integer as short_quantity
    from wms_private.pipeline_allocation() a
    where a.order_id in (select q.order_id from queue q)
    group by a.order_id
  )
  select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform,
    l.items, l.short_quantity, wms_private.combined_orders(o.id),
    wms_private.seller_items(o.id, o.work_items), q.ready
  from queue q
  join lines l on l.order_id = q.order_id
  join public.orders o on o.id = q.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ordered_at, o.id;
$$;

create function public.get_packing_counts()
returns table (ready integer, not_ready integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where r.ready)::integer, count(*) filter (where not r.ready)::integer
  from wms_private.packing_readiness() r
  where wms_private.has_warehouse_access();
$$;

revoke all on function wms_private.packing_readiness(), public.get_packing_queue(integer, text),
  public.get_packing_counts() from public, anon, authenticated;
grant execute on function public.get_packing_queue(integer, text), public.get_packing_counts() to authenticated;

commit;
