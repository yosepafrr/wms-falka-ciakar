-- WMS-040: beranda PIC Hanca dan barang yang menunggu diperiksa PIC Finishing.
begin;

-- Barang pesanan yang belum selesai dijahit dengan batas kirim lewat atau kurang dari 48 jam.
-- sewers: siapa yang sedang memegang SKU itu. Jahitan tidak terikat ke satu pesanan.
create function public.get_hanca_deadlines()
returns table (
  order_id uuid, external_order_id text, store_name text, sku text, product text, variant text,
  stage text, quantity integer, ship_by timestamptz, sewers text
)
language sql stable security definer set search_path = '' as $$
  with goods as (
    select s.order_id, s.sku, min(s.product) as product, min(s.variant) as variant,
      sum(s.to_cut)::integer as to_cut, sum(s.from_cut)::integer as cut, sum(s.from_sewing)::integer as sewing
    from wms_private.stock_segments() s
    where wms_private.can_manage_sewing()
    group by s.order_id, s.sku
  )
  select o.id, o.external_order_id, s.display_name, g.sku, g.product, g.variant, v.stage, v.quantity, o.ship_by,
    case when v.stage = 'sewing' then (
      select string_agg(t.name || ' ' || l.quantity || ' pcs', ', ' order by lower(t.name))
      from public.sewer_levels l join public.team_members t on t.id = l.sewer_id
      where l.sku = g.sku and l.stage = 'sewing' and l.quantity > 0
    ) end
  from goods g
  join public.orders o on o.id = g.order_id
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (values ('cut', g.to_cut), ('sew', g.cut), ('sewing', g.sewing)) as v(stage, quantity)
  where v.quantity > 0 and o.ship_by < now() + interval '48 hours'
  order by o.ship_by, o.ordered_at, o.id, g.sku, v.stage
  limit 100;
$$;

-- PIC Hanca ikut melihat barang yang sudah disetor dan menunggu diperiksa.
create or replace function public.get_sewer_levels()
returns table (
  sku text, display_name text, image_url text, stage public.production_stage, sewer_id uuid, sewer_name text,
  quantity integer, rework integer, rework_note text
)
language sql stable security definer set search_path = '' as $$
  select l.sku, m.display_name, m.image_url, l.stage, l.sewer_id, t.name, l.quantity, l.rework, l.rework_note
  from public.sewer_levels l
  join public.master_products m on m.sku = l.sku
  left join public.team_members t on t.id = l.sewer_id
  where l.quantity > 0
    and (wms_private.can_manage_sewing() or (l.stage = 'finishing' and wms_private.can_manage_finishing()))
  order by lower(t.name) nulls last, m.display_name, l.sku;
$$;

revoke all on function public.get_hanca_deadlines() from public, anon, authenticated;
grant execute on function public.get_hanca_deadlines() to authenticated;

commit;
