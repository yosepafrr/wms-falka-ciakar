-- WMS-041: beranda, barang yang diperbaiki, dan riwayat untuk PIC Finishing.
begin;

-- Barang pesanan yang menunggu diperiksa dengan batas kirim lewat atau kurang dari 48 jam.
-- sewers: siapa yang menjahit SKU itu. Barang di finishing tidak terikat ke satu pesanan.
create function public.get_finishing_deadlines()
returns table (
  order_id uuid, external_order_id text, store_name text, sku text, product text, variant text,
  stage text, quantity integer, ship_by timestamptz, sewers text
)
language sql stable security definer set search_path = '' as $$
  with goods as (
    select s.order_id, s.sku, min(s.product) as product, min(s.variant) as variant,
      sum(s.from_finishing)::integer as quantity
    from wms_private.stock_segments() s
    where wms_private.can_manage_finishing()
    group by s.order_id, s.sku
  )
  select o.id, o.external_order_id, s.display_name, g.sku, g.product, g.variant, 'finishing', g.quantity, o.ship_by,
    (select string_agg(t.name || ' ' || l.quantity || ' pcs', ', ' order by lower(t.name))
      from public.sewer_levels l join public.team_members t on t.id = l.sewer_id
      where l.sku = g.sku and l.stage = 'finishing' and l.quantity > 0)
  from goods g
  join public.orders o on o.id = g.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where g.quantity > 0 and o.ship_by < now() + interval '48 hours'
  order by o.ship_by, o.ordered_at, o.id, g.sku
  limit 100;
$$;

-- Hasil pemeriksaan terbaru: lolos ke rak atau kembali ke penjahit.
create function public.get_finishing_history()
returns table (
  id uuid, sku text, display_name text, image_url text, quantity integer, passed boolean,
  sewer_name text, note text, recorded_at timestamptz, recorded_by_name text
)
language sql stable security definer set search_path = '' as $$
  select v.id, v.sku, m.display_name, m.image_url, v.quantity, v.to_stage is null, t.name, v.note, v.recorded_at, p.display_name
  from public.production_movements v
  join public.master_products m on m.sku = v.sku
  left join public.team_members t on t.id = v.worker_id
  left join public.profiles p on p.id = v.recorded_by
  where v.from_stage = 'finishing' and wms_private.can_manage_finishing()
  order by v.recorded_at desc, v.id
  limit 50;
$$;

-- Jumlah hari ini menurut tanggal WIB.
create function public.get_finishing_counts()
returns table (waiting integer, reworking integer, passed_today integer, returned_today integer)
language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(l.quantity), 0)::integer from public.sewer_levels l where l.stage = 'finishing'),
    (select coalesce(sum(l.rework), 0)::integer from public.sewer_levels l where l.stage = 'sewing'),
    coalesce(sum(v.quantity) filter (where v.to_stage is null), 0)::integer,
    coalesce(sum(v.quantity) filter (where v.to_stage = 'sewing'), 0)::integer
  from (select 1) one
  left join public.production_movements v on v.from_stage = 'finishing'
    and v.recorded_at >= date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta'
  having wms_private.can_manage_finishing();
$$;

-- PIC Finishing ikut melihat barang yang ia kembalikan dan masih diperbaiki.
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
    and (wms_private.can_manage_sewing()
      or ((l.stage = 'finishing' or l.rework > 0) and wms_private.can_manage_finishing()))
  order by lower(t.name) nulls last, m.display_name, l.sku;
$$;

revoke all on function public.get_finishing_deadlines(), public.get_finishing_history(), public.get_finishing_counts()
  from public, anon, authenticated;
grant execute on function public.get_finishing_deadlines(), public.get_finishing_history(), public.get_finishing_counts()
  to authenticated;

commit;
