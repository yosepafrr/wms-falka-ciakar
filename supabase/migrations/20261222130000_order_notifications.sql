-- WMS-004 dan WMS-013: notifikasi pesanan masuk dan batal, langganan push, dan siaran realtime (ADR-018).
begin;

create type public.order_notification_kind as enum ('new_order', 'cancelled');

create table public.order_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  kind public.order_notification_kind not null,
  created_at timestamptz not null default now(),
  push_claimed_at timestamptz,
  -- Webhook berulang untuk peristiwa yang sama tidak membuat notifikasi kedua.
  unique (order_id, kind)
);

create index order_notifications_created_at_idx on public.order_notifications (created_at desc, id desc);
create index order_notifications_push_idx on public.order_notifications (created_at) where push_claimed_at is null;

alter table public.order_notifications enable row level security;
revoke all on public.order_notifications from public, anon, authenticated;
grant select on public.order_notifications to authenticated;
create policy warehouse_read_notifications on public.order_notifications
  for select to authenticated using (exists (
    select 1 from public.profiles where id = (select auth.uid()) and role in ('warehouse_admin', 'owner', 'super_admin')
  ));

create table public.notification_reads (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  read_through timestamptz not null
);

create table public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 2000),
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}=?$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}(==)?$'),
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);
alter table public.notification_reads enable row level security;
alter table public.push_subscriptions enable row level security;
revoke all on public.notification_reads, public.push_subscriptions from public, anon, authenticated;

create function wms_private.notify_order_change()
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

  if v_new in ('ready', 'arranged') then
    insert into public.order_notifications (order_id, kind) values (new.id, 'new_order')
      on conflict (order_id, kind) do nothing;
  elsif v_new = 'cancelled' and v_old is not null and v_old <> 'cancelled' then
    insert into public.order_notifications (order_id, kind) values (new.id, 'cancelled')
      on conflict (order_id, kind) do nothing;
  end if;
  return null;
end;
$$;

-- Pesanan yang sudah ada saat migrasi tidak memicu notifikasi susulan.
insert into public.order_notifications (order_id, kind, created_at, push_claimed_at)
  select o.id, 'new_order', o.ordered_at, now()
  from public.orders o join public.marketplace_stores s on s.id = o.store_id
  where wms_private.order_status_group(s.platform, o.source_status, false) in ('ready', 'arranged');
insert into public.notification_reads (user_id, read_through) select id, now() from public.profiles;

create trigger notify_order_change
  after insert or update of source_status on public.orders
  for each row execute function wms_private.notify_order_change();

create function public.get_order_notifications()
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
  from public.order_notifications n
  join public.orders o on o.id = n.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where wms_private.has_warehouse_access()
  order by n.created_at desc, n.id desc
  limit 50;
$$;

-- p_through = waktu notifikasi terbaru yang sudah dilihat, agar notifikasi yang baru datang tetap belum dibaca.
create function public.mark_notifications_read(p_through timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  insert into public.notification_reads (user_id, read_through)
    values ((select auth.uid()), least(p_through, now()))
  on conflict (user_id) do update
    set read_through = greatest(notification_reads.read_through, excluded.read_through);
end;
$$;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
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

create function public.delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

-- Notifikasi diklaim sebelum dikirim agar tidak terkirim dua kali. Peristiwa lebih dari satu jam dilewati.
create function public.claim_push_notifications()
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
    'id', c.id, 'orderId', c.order_id, 'kind', c.kind,
    'externalOrderId', o.external_order_id, 'storeName', s.display_name
  ) order by c.created_at)
  into v_notifications
  from claimed c
  join public.orders o on o.id = c.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where c.created_at > now() - interval '1 hour';
  if v_notifications is null then return null; end if;

  return jsonb_build_object('notifications', v_notifications, 'subscriptions', coalesce((
    select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
    from public.push_subscriptions p
    join public.profiles u on u.id = p.user_id and u.role in ('warehouse_admin', 'owner', 'super_admin')
  ), '[]'::jsonb));
end;
$$;

create function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint;
$$;

revoke all on function
  wms_private.notify_order_change(),
  public.get_order_notifications(),
  public.mark_notifications_read(timestamptz),
  public.save_push_subscription(text, text, text),
  public.delete_push_subscription(text),
  public.claim_push_notifications(),
  public.remove_push_subscription(text)
  from public, anon, authenticated;
grant execute on function
  public.get_order_notifications(),
  public.mark_notifications_read(timestamptz),
  public.save_push_subscription(text, text, text),
  public.delete_push_subscription(text)
  to authenticated;
grant execute on function public.claim_push_notifications(), public.remove_push_subscription(text) to service_role;

-- RLS tabel tetap berlaku untuk setiap penerima siaran.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;
alter publication supabase_realtime add table public.orders, public.order_notifications;

commit;
