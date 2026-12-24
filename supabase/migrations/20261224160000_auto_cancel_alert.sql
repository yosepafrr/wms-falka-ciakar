begin;

-- Tanggal WIB pesanan batal otomatis jika belum diserahkan ke kurir. Lihat ADR-033.
-- TikTok Shop mengirim waktunya. Shopee tidak, jadi tanggalnya dihitung dari batas kirim dan status pengiriman.
create function wms_private.auto_cancel_date(
  p_platform public.marketplace_platform, p_status text, p_service text, p_ship_by timestamptz, p_cancel_by timestamptz
)
returns date language sql immutable set search_path = '' as $$
  select case p_platform
    -- Batas tepat tengah malam berarti pesanan masih bisa dikirim sampai akhir hari sebelumnya.
    when 'tiktok' then ((p_cancel_by - interval '1 second') at time zone 'Asia/Jakarta')::date
    when 'shopee' then (p_ship_by at time zone 'Asia/Jakarta')::date + case
      when p_status = 'READY_TO_SHIP' then 1
      when p_service ~* '(next|same) ?day|instant' then 2
      else 3
    end
  end;
$$;

create function wms_private.auto_cancel_on(p_order_id uuid, p_group text)
returns date language sql stable security definer set search_path = '' as $$
  select wms_private.auto_cancel_date(
    s.platform, o.source_status, concat_ws(' ', o.shipping_service, o.shipping_carrier), o.ship_by, o.cancel_by
  )
  from public.orders o join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id and p_group in ('ready', 'arranged', 'packed');
$$;
revoke all on function
  wms_private.auto_cancel_date(public.marketplace_platform, text, text, timestamptz, timestamptz),
  wms_private.auto_cancel_on(uuid, text)
from public, anon, authenticated;

CREATE OR REPLACE FUNCTION wms_private.matches_attention(p_attention text, p_order_id uuid, p_group text, p_platform marketplace_platform, p_status text, p_ship_by timestamp with time zone, p_buyer_message text, p_packages jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case coalesce(p_attention, 'all')
    when 'all' then true
    when 'overdue' then coalesce(wms_private.due_status(p_ship_by, p_group, now()) = 'overdue', false)
    when 'today' then coalesce(wms_private.due_status(p_ship_by, p_group, now()) = 'today', false)
    when 'cancel_request' then wms_private.cancel_requested(p_order_id, p_group)
    -- Pesanan yang masih aktif setelah tanggalnya lewat tetap dihitung hari ini.
    when 'cancel_today' then coalesce(wms_private.auto_cancel_on(p_order_id, p_group) <= (now() at time zone 'Asia/Jakarta')::date, false)
    when 'cancel_tomorrow' then coalesce(wms_private.auto_cancel_on(p_order_id, p_group) = (now() at time zone 'Asia/Jakarta')::date + 1, false)
    when 'message' then p_group in ('ready', 'arranged') and p_buyer_message is not null
    when 'unprinted' then case
      when p_group in ('arranged', 'packed')
        and wms_private.order_status_group(p_platform, p_status, false) = 'arranged'
      then exists (
        select 1 from jsonb_array_elements(wms_private.packages_with_prints(p_order_id, p_packages)) p
        where (p->>'printCount')::integer = 0
      )
      else false
    end
    else false
  end;
$function$
;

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
