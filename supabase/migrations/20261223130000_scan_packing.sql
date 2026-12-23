-- Scan label saat packing (WMS-026): cari isi satu paket dari nomor resi, nomor paket, atau nomor pesanan.
begin;

create function public.find_packing_package(p_code text)
returns table (
  id uuid, external_order_id text, store_id uuid, store_name text, platform public.marketplace_platform,
  state text, packed_at timestamptz, packed_by_name text, buyer_message text,
  package_count integer, items jsonb, short_quantity integer
)
language sql stable security definer set search_path = '' as $$
  with codes as (
    select distinct c.code
    from (select btrim(p_code) as raw) r
    cross join lateral (values (r.raw), (upper(r.raw))) as c(code)
    where wms_private.has_warehouse_access() and length(r.raw) between 4 and 100
  ),
  matched as (
    select o.id from public.orders o join codes c on o.external_order_id = c.code
    union
    select o.id from public.orders o join codes c
      on o.packages @> jsonb_build_array(jsonb_build_object('trackingNumber', c.code))
      or o.packages @> jsonb_build_array(jsonb_build_object('id', c.code))
  ),
  -- Pesanan lain di paket yang sama harus ikut dimasukkan.
  package as (
    select m.id from matched m
    union
    select (other->>'id')::uuid
    from matched m
    cross join lateral jsonb_array_elements(wms_private.combined_orders(m.id)) as c(other)
  ),
  allocation as materialized (
    select * from wms_private.pipeline_allocation() where exists (select 1 from package)
  )
  select o.id, o.external_order_id, s.id, s.display_name, s.platform,
    case
      when wms_private.order_status_group(s.platform, o.source_status, false) = 'cancelled' then 'cancelled'
      when k.order_id is not null then 'packed'
      when not wms_private.is_awaiting_packing(s.platform, o.source_status) then 'not_waiting'
      when lines.items is null then 'no_items'
      else 'waiting'
    end,
    k.packed_at, p.display_name, o.buyer_message,
    jsonb_array_length(o.packages), coalesce(lines.items, '[]'::jsonb), coalesce(lines.short_quantity, 0)
  from package
  join public.orders o on o.id = package.id
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  left join public.profiles p on p.id = k.packed_by
  left join lateral (
    select
      jsonb_agg(jsonb_build_object(
        'sku', l.sku, 'product', l.product, 'variant', l.variant, 'imageUrl', l.image_url,
        'quantity', l.quantity, 'short', coalesce(a.quantity - a.from_rak, 0),
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by l.sku) as items,
      sum(coalesce(a.quantity - a.from_rak, 0))::integer as short_quantity
    from wms_private.warehouse_lines(o.work_items) l
    left join allocation a on a.order_id = o.id and a.sku = l.sku
  ) lines on true
  order by o.ordered_at, o.id;
$$;
revoke all on function public.find_packing_package(text) from public, anon, authenticated;
grant execute on function public.find_packing_package(text) to authenticated;

commit;
