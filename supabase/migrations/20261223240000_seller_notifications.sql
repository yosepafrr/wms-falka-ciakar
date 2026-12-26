-- WMS-004: seller menerima notifikasi pesanan dari tokonya sendiri (ADR-018).
begin;

create function wms_private.has_notification_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select wms_private.has_warehouse_access() or wms_private.is_seller();
$$;
revoke all on function wms_private.has_notification_access() from public, anon, authenticated;

create or replace function public.get_order_notifications()
returns table (
  id uuid, order_id uuid, kind public.order_notification_kind, created_at timestamptz,
  external_order_id text, store_name text, platform public.marketplace_platform, unread boolean
)
language sql stable security definer set search_path = '' as $$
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
  where (select wms_private.has_warehouse_access()) or ss.store_id is not null
  order by n.created_at desc, n.id desc
  limit 50;
$$;

create or replace function public.mark_notifications_read(p_through timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_notification_access() then
    raise insufficient_privilege using message = 'Notification access is required';
  end if;
  insert into public.notification_reads (user_id, read_through)
    values ((select auth.uid()), least(p_through, now()))
  on conflict (user_id) do update
    set read_through = greatest(notification_reads.read_through, excluded.read_through);
end;
$$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_notification_access() then
    raise insufficient_privilege using message = 'Notification access is required';
  end if;
  -- Backend mengirim ke alamat ini, jadi hanya layanan push browser yang diterima.
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/' then
    raise check_violation using message = 'Push service is not supported';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
    values (p_endpoint, (select auth.uid()), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

-- Perangkat seller dipisah dari subscriptions agar worker versi lama tidak mengirim pesanan toko lain ke seller.
create or replace function public.claim_push_notifications()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_notifications jsonb;
begin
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
  where c.created_at > now() - interval '1 hour';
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
$$;

commit;
