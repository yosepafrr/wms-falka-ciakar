-- WMS-022: kelompok Pengantaran Gagal dan Pengembalian dari data retur, bukan hanya status pesanan (ADR-014).
begin;

-- Hanya untuk tampilan. Status pesanan tetap menjadi dasar packing, produksi, koreksi, dan penerimaan retur,
-- dan pesanan yang masih dikerjakan gudang tidak pernah berpindah kelompok.
create function wms_private.order_display_group(p_order_id uuid, p_group text)
returns text language sql stable security definer set search_path = '' as $$
  select case when p_group not in ('shipped', 'completed', 'cancelled', 'other') then p_group else coalesce((
    select case
        when bool_or(x.undelivered) then 'failed'
        when count(*) > 0 then 'returned'
      end
    from (
      -- Paket yang masih dibawa kurir saat returnya diajukan tidak pernah sampai ke pembeli.
      select r.with_courier as undelivered
      from public.orders o
      join public.marketplace_stores s on s.id = o.store_id
      join public.marketplace_returns r on r.store_id = o.store_id and r.external_order_id = o.external_order_id
      -- Refund tanpa barang ikut dihitung. Pengajuan yang ditolak atau dibatalkan tidak.
      where o.id = p_order_id and wms_private.return_stage(
        s.platform, r.source_status, true, r.with_courier, r.via_marketplace, r.logistics_status) <> 'closed'
      union all
      select v.reason = 'failed_delivery' from public.order_returns v
      where v.order_id = p_order_id and v.cancelled_at is null
    ) x
  ), p_group) end;
$$;
revoke all on function wms_private.order_display_group(uuid, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION wms_private.order_feed_filtered(p_platform text, p_store_id uuid, p_search text, p_warehouse_only boolean)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_id uuid, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, buyer_message text, shipping_service text, shipping_carrier text, packages jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    case when p_warehouse_only then eligible.items else o.work_items end,
    s.id, s.display_name, s.platform,
    wms_private.order_display_group(o.id, wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null)),
    k.packed_at, o.ship_by, o.buyer_message, o.shipping_service, o.shipping_carrier, o.packages
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select jsonb_agg(item order by line_number) as items
    from jsonb_array_elements(o.work_items) with ordinality as lines(item, line_number)
    join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  ) eligible
  where wms_private.has_warehouse_access()
    and (not p_warehouse_only or eligible.items is not null)
    and (coalesce(p_platform, 'all') = 'all' or s.platform::text = p_platform)
    and (p_store_id is null or s.id = p_store_id)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(o.external_order_id), lower(btrim(p_search))) > 0
      or strpos(lower(o.work_items::text), lower(btrim(p_search))) > 0
      or strpos(lower(o.packages::text), lower(btrim(p_search))) > 0
    );
$function$;

-- Grafik pesanan masuk tetap mengecualikan semua pesanan batal.
CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with feed as materialized (
    select f.* from wms_private.order_feed_filtered('all', null, null, false) f
  ),
  board as materialized (
    select b.* from public.get_production_board() b
  ),
  short as (
    select b.sku, b.display_name, b.demand - b.rak as quantity from board b where b.demand > b.rak
  ),
  days as (
    select generate_series(0, 6) as ago, (now() at time zone 'Asia/Jakarta')::date as today
  )
  select jsonb_build_object(
    'stages', (
      select jsonb_build_object(
        'ready', count(*) filter (where f.status_group = 'ready'),
        'arranged', count(*) filter (where f.status_group = 'arranged'),
        'packed', count(*) filter (where f.status_group = 'packed')
      ) from feed f
    ),
    'attention', (
      select jsonb_object_agg(a.kind, (
        select count(*) from feed f where wms_private.matches_attention(
          a.kind, f.id, f.status_group, f.platform, f.source_status, f.ship_by, f.buyer_message, f.packages
        )
      )) from unnest(array['overdue', 'today', 'unprinted', 'message']) as a(kind)
    ),
    'production', (
      select jsonb_build_object(
        'cut', coalesce(sum(b.to_cut), 0), 'sew', coalesce(sum(b.cut - b.surplus_cut), 0),
        'sewing', coalesce(sum(b.sewing), 0), 'finishing', coalesce(sum(b.finishing), 0)
      ) from board b
    ),
    'shortageTotal', (select count(*) from short),
    'shortages', coalesce((
      select jsonb_agg(jsonb_build_object('sku', t.sku, 'product', t.display_name, 'quantity', t.quantity)
        order by t.quantity desc, t.display_name, t.sku)
      from (select * from short order by quantity desc, display_name, sku limit 5) t
    ), '[]'::jsonb),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'date', d.today - d.ago, 'shopee', c.shopee, 'tiktok', c.tiktok
      ) order by d.ago desc)
      from days d
      cross join lateral (
        select count(*) filter (where f.platform = 'shopee') as shopee,
          count(*) filter (where f.platform = 'tiktok') as tiktok
        from feed f
        where wms_private.order_status_group(f.platform, f.source_status, false) <> 'cancelled' and (f.ordered_at at time zone 'Asia/Jakarta')::date = d.today - d.ago
      ) c
    ),
    'stores', case when wms_private.has_management_access() then coalesce((
      select jsonb_agg(jsonb_build_object('platform', g.platform, 'total', g.total, 'lastSyncedAt', g.synced_at)
        order by g.platform)
      from (
        select s.platform, count(*) as total, max(o.synced_at) as synced_at
        from public.marketplace_stores s
        left join lateral (select max(x.synced_at) as synced_at from public.orders x where x.store_id = s.id) o on true
        group by s.platform
      ) g
    ), '[]'::jsonb) end
  )
  where wms_private.has_warehouse_access();
$function$;

-- can_correct tetap memakai kelompok dari status pesanan.
CREATE OR REPLACE FUNCTION public.get_order_detail(p_order_id uuid)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, due_status text, buyer_message text, shipping_service text, shipping_carrier text, packages jsonb, can_print boolean, can_correct boolean, lines jsonb, corrections jsonb, synced_at timestamp with time zone, seller_items jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    wms_private.items_with_components(o.work_items),
    s.display_name, s.platform, wms_private.order_display_group(o.id, g.status_group), k.packed_at,
    o.ship_by, wms_private.due_status(o.ship_by, g.status_group, now()),
    o.buyer_message, o.shipping_service, o.shipping_carrier,
    wms_private.packages_with_prints(o.id, o.packages),
    wms_private.order_status_group(s.platform, o.source_status, false) = 'arranged',
    wms_private.has_warehouse_access() and k.order_id is null
      and g.status_group in ('unpaid', 'ready', 'arranged', 'failed'),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.product, a.sku)
      from wms_private.pipeline_allocation() a where a.order_id = o.id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'originalSku', c.original_sku, 'originalQuantity', c.original_quantity,
        'sku', c.sku, 'quantity', c.quantity, 'components', c.components, 'reason', c.reason,
        'correctedBy', p.display_name, 'correctedAt', c.corrected_at
      ) order by c.id desc)
      from public.order_item_corrections c
      join public.profiles p on p.id = c.corrected_by
      where c.order_id = o.id
    ), '[]'::jsonb),
    o.synced_at,
    case when exists (select 1 from wms_private.warehouse_lines(o.work_items))
      then wms_private.seller_items(o.id, o.work_items) else '[]'::jsonb end
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group
  ) g
  where o.id = p_order_id and wms_private.has_warehouse_access();
$function$;

CREATE OR REPLACE FUNCTION public.get_seller_orders(p_view text DEFAULT 'waiting'::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, store_name text, platform marketplace_platform, items jsonb, packing_status text, packed_at timestamp with time zone, production_stage text, status_group text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with mine as (
    select o.*, s.display_name as store_name, s.platform, k.packed_at,
      wms_private.order_display_group(o.id, wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null)) as status_group,
      case
        when k.order_id is not null then 'packed'
        when not exists (select 1 from wms_private.warehouse_lines(o.work_items)) then 'not_warehouse'
        when wms_private.is_awaiting_packing(s.platform, o.source_status) then 'waiting'
        else 'other'
      end as packing_status
    from public.orders o
    join public.marketplace_stores s on s.id = o.store_id
    join public.store_sellers ss on ss.store_id = s.id and ss.seller_id = (select auth.uid())
    left join public.order_packings k on k.order_id = o.id
    where wms_private.is_seller()
  ),
  stages as (
    select x.order_id,
      (array_agg(x.stage order by wms_private.stage_rank(x.stage) desc))[1] as stage
    from (
      select a.order_id, wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut) as stage
      from wms_private.pipeline_allocation() a
      where a.order_id in (select id from mine where packing_status = 'waiting')
    ) x
    group by x.order_id
  )
  select m.id, m.external_order_id, m.ordered_at, m.source_status, m.store_name, m.platform,
    m.work_items, m.packing_status, m.packed_at, st.stage, m.status_group
  from mine m
  left join stages st on st.order_id = m.id
  where coalesce(p_view, 'all') not in ('waiting', 'packed') or m.packing_status = p_view
  order by
    case when p_view = 'packed' then m.packed_at end desc nulls last,
    case when p_view = 'waiting' then m.ordered_at end asc,
    m.ordered_at desc, m.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$function$;

commit;
