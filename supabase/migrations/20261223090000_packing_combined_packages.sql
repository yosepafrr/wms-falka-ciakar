-- Halaman Packing menandai pesanan yang dikirim dalam satu paket (WMS-019).
begin;

-- Pesanan lain di paket yang sama, selain yang batal, beserta status packing-nya.
create function wms_private.combined_orders(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', o.id, 'externalOrderId', o.external_order_id,
      'packed', exists (select 1 from public.order_packings k where k.order_id = o.id)
    ) order by o.external_order_id
  ), '[]'::jsonb)
  from public.orders t
  join public.marketplace_stores s on s.id = t.store_id
  join public.orders o on o.store_id = t.store_id and o.id <> t.id
  where t.id = p_order_id
    and exists (
      select 1 from jsonb_array_elements(t.packages) as p(package)
      where o.packages @> jsonb_build_array(jsonb_build_object('id', p.package->'id'))
    )
    and wms_private.order_status_group(s.platform, o.source_status, false) <> 'cancelled';
$$;
revoke all on function wms_private.combined_orders(uuid) from public, anon, authenticated;

drop function public.get_packing_queue(integer);
create function public.get_packing_queue(p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb, short_quantity integer,
  combined_orders jsonb
)
language sql stable security definer set search_path = '' as $$
  with queue as materialized (
    select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform,
      jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
        'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.sku) as items,
      sum(a.quantity - a.from_rak)::integer as short_quantity
    from wms_private.pipeline_allocation() a
    join public.orders o on o.id = a.order_id
    join public.marketplace_stores s on s.id = o.store_id
    where wms_private.has_warehouse_access()
    group by o.id, s.id
    order by o.ordered_at, o.id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  )
  select q.id, q.external_order_id, q.ordered_at, q.source_status, q.display_name, q.platform,
    q.items, q.short_quantity, wms_private.combined_orders(q.id)
  from queue q
  order by q.ordered_at, q.id;
$$;
revoke all on function public.get_packing_queue(integer) from public, anon, authenticated;
grant execute on function public.get_packing_queue(integer) to authenticated;

commit;
