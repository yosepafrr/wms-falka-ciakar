begin;

-- Dasbor memakai cakupan SKU yang sama dengan Daftar Pesanan.
CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with feed as materialized (
    select f.* from wms_private.order_feed_filtered('all', null, null, true) f
  ),
  board as materialized (
    select b.* from public.get_production_board() b
  ),
  short as (
    select b.sku, b.display_name, b.demand - b.rak as quantity from board b where b.demand > b.rak
  ),
  cancelling as materialized (
    select f.id, f.external_order_id, f.platform, f.store_name, f.status_group, f.ship_by, c.cancel_on,
      c.cancel_on <= (now() at time zone 'Asia/Jakarta')::date as today
    from feed f
    cross join lateral (select wms_private.auto_cancel_on(f.id, f.status_group) as cancel_on) c
    where c.cancel_on <= (now() at time zone 'Asia/Jakarta')::date + 1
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
      )) from unnest(array['cancel_request', 'overdue', 'today', 'unprinted', 'message']) as a(kind)
    ),
    -- cancelBy hanya ada untuk TikTok Shop. Jam pembatalan Shopee tidak diketahui, jadi didahulukan.
    'autoCancel', (
      select jsonb_build_object(
        'today', count(*) filter (where c.today), 'tomorrow', count(*) filter (where not c.today),
        'orders', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', t.id, 'externalOrderId', t.external_order_id, 'platform', t.platform, 'storeName', t.store_name,
            'group', t.status_group, 'today', t.today, 'cancelBy', t.cancel_by
          ) order by not t.today, t.cancel_by nulls first, t.ship_by, t.id)
          from (
            select x.*, o.cancel_by from cancelling x join public.orders o on o.id = x.id
            order by not x.today, o.cancel_by nulls first, x.ship_by, x.id limit 5
          ) t
        ), '[]'::jsonb)
      ) from cancelling c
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
        'date', d.today - d.ago, 'shopee', c.shopee, 'tiktok', c.tiktok, 'manual', c.manual
      ) order by d.ago desc)
      from days d
      cross join lateral (
        select count(*) filter (where f.platform = 'shopee') as shopee,
          count(*) filter (where f.platform = 'tiktok') as tiktok,
          count(*) filter (where f.platform = 'manual') as manual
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
        where s.platform <> 'manual'
        group by s.platform
      ) g
    ), '[]'::jsonb) end
  )
  where wms_private.has_warehouse_access();
$function$
;

commit;
