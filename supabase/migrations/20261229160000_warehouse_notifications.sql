begin;

-- Periksa SKU efektif sebelum membuat notifikasi. Pesanan campuran cukup punya satu SKU gudang.
create or replace function wms_private.notify_order_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_platform public.marketplace_platform;
  v_old text;
  v_new text;
begin
  select platform into v_platform from public.marketplace_stores where id = new.store_id;
  v_new := wms_private.order_status_group(v_platform, new.source_status, false);
  if tg_op = 'UPDATE' then
    v_old := wms_private.order_status_group(v_platform, old.source_status, false);
  end if;

  if wms_private.warehouse_order_items(new.work_items) is null then
    return null;
  end if;

  if v_platform = 'shopee' and new.source_status = 'IN_CANCEL' then
    return null;
  elsif v_new in ('ready', 'arranged') then
    insert into public.order_notifications (order_id, kind) values (new.id, 'new_order')
      on conflict (order_id, kind) do nothing;
  elsif v_new = 'cancelled' and v_old is not null and v_old <> 'cancelled'
    -- Catatan masuk tetap tersedia setelah notifikasi dibaca atau dikirim.
    and exists (
      select 1 from public.order_notifications
      where order_id = new.id and kind = 'new_order'
    ) then
    insert into public.order_notifications (order_id, kind) values (new.id, 'cancelled')
      on conflict (order_id, kind) do nothing;
  end if;
  return null;
end;
$$;


-- Riwayat lama tetap tersimpan. RLS juga berlaku untuk siaran realtime.
create function wms_private.can_read_warehouse_notification(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select wms_private.has_warehouse_access() and exists (
    select 1 from public.orders o where o.id = p_order_id
      and wms_private.warehouse_order_items(o.work_items) is not null
  );
$$;
revoke all on function wms_private.can_read_warehouse_notification(uuid) from public, anon, authenticated;
grant execute on function wms_private.can_read_warehouse_notification(uuid) to authenticated;
alter policy warehouse_read_notifications on public.order_notifications
  using (kind <> 'ready' and wms_private.can_read_warehouse_notification(order_id));

CREATE OR REPLACE FUNCTION public.get_order_notifications()
 RETURNS TABLE(id uuid, order_id uuid, kind order_notification_kind, created_at timestamp with time zone, external_order_id text, store_name text, platform marketplace_platform, unread boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select n.id, n.order_id, n.kind, n.created_at, o.external_order_id, s.display_name, s.platform,
    n.created_at > coalesce(
      (select r.read_through from public.notification_reads r where r.user_id = (select auth.uid())),
      (select p.created_at from public.profiles p where p.id = (select auth.uid()))
    )
    -- Riwayat sebelum toko dihubungkan ke seller tidak dihitung sebagai notifikasi baru.
    and n.created_at > coalesce(ss.assigned_at, '-infinity')
  from public.order_notifications n
  join public.orders o on o.id = n.order_id
  join public.marketplace_stores s on s.id = o.store_id
  left join public.store_sellers ss
    on ss.store_id = o.store_id and ss.seller_id = (select auth.uid()) and (select wms_private.is_seller())
  where (((select wms_private.has_warehouse_access()) and n.kind <> 'ready') or ss.store_id is not null)
    and (n.kind = 'ready' or wms_private.warehouse_order_items(o.work_items) is not null)
  order by n.created_at desc, n.id desc
  limit 50;
$function$;

CREATE OR REPLACE FUNCTION public.claim_push_notifications()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_notifications jsonb;
begin
  -- Pesanan manual seller diberi tahu sekali, saat barangnya siap dan cara penyerahannya belum dipilih.
  if exists (
    select 1 from public.manual_orders m join public.orders o on o.id = m.order_id
    join public.store_sellers ss on ss.store_id = o.store_id
    where o.source_status = 'READY' and m.delivery_method is null
      and not exists (select 1 from public.order_notifications n where n.order_id = o.id and n.kind = 'ready')
  ) then
    insert into public.order_notifications (order_id, kind)
    select r.order_id, 'ready' from wms_private.packing_readiness() r
    join public.manual_orders m on m.order_id = r.order_id and m.delivery_method is null
    join public.orders o on o.id = r.order_id
    join public.store_sellers ss on ss.store_id = o.store_id
    where r.goods_ready
    on conflict (order_id, kind) do nothing;
  end if;

  with claimed as (
    update public.order_notifications n set push_claimed_at = now()
    where n.push_claimed_at is null
    returning n.id, n.order_id, n.kind, n.created_at
  )
  select jsonb_agg(jsonb_build_object(
    'id', c.id, 'orderId', c.order_id, 'kind', c.kind, 'storeId', o.store_id,
    'externalOrderId', o.external_order_id, 'storeName', s.display_name
  ) order by c.created_at)
  into v_notifications
  from claimed c
  join public.orders o on o.id = c.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where c.created_at > now() - interval '1 hour'
    and (c.kind = 'ready' or wms_private.warehouse_order_items(o.work_items) is not null);
  if v_notifications is null then return null; end if;

  return jsonb_build_object(
    'notifications', v_notifications,
    'subscriptions', coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
      from public.push_subscriptions p
      join public.profiles u on u.id = p.user_id and u.role in ('warehouse_admin', 'owner', 'super_admin')
    ), '[]'::jsonb),
    'sellerSubscriptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'storeIds', st.ids
      ))
      from public.push_subscriptions p
      join public.profiles u on u.id = p.user_id and u.role = 'seller'
      join (
        select seller_id, jsonb_agg(store_id) as ids from public.store_sellers group by seller_id
      ) st on st.seller_id = u.id
    ), '[]'::jsonb)
  );
end;
$function$;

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
    join public.master_products m on m.sku = b.sku and m.process_in_warehouse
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
