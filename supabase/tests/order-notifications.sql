begin;

insert into auth.users (id, email) values
  ('b4000000-0000-4000-8000-000000000001', 'notify-admin@fixture.invalid'),
  ('b4000000-0000-4000-8000-000000000002', 'notify-seller@fixture.invalid'),
  ('b4000000-0000-4000-8000-000000000003', 'notify-owner@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'b4000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'b4000000-0000-4000-8000-000000000002';
update public.profiles set role = 'owner' where id = 'b4000000-0000-4000-8000-000000000003';
insert into public.notification_reads (user_id, read_through) values
  ('b4000000-0000-4000-8000-000000000001', now() - interval '1 minute'),
  ('b4000000-0000-4000-8000-000000000003', now() - interval '1 minute');

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b4000000-0000-4000-8000-0000000000a1', 'shopee', 'notify-shop', 'Toko Notif');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
  select 'b4000000-0000-4000-8000-0000000000a1', v.id, now(), v.status, now(), '[]'
  from (values ('n-unpaid', 'UNPAID'), ('n-ready', 'READY_TO_SHIP'), ('n-shipped', 'SHIPPED'), ('n-old-cancel', 'CANCELLED')) as v(id, status);

do $$
begin
  if (select array_agg(o.external_order_id || ':' || n.kind) from public.order_notifications n join public.orders o on o.id = n.order_id
      where o.external_order_id like 'n-%') is distinct from array['n-ready:new_order'] then
    raise exception 'First status created the wrong notifications';
  end if;
  update public.orders set source_status = 'READY_TO_SHIP' where external_order_id in ('n-unpaid', 'n-ready');
  update public.orders set source_status = 'PROCESSED' where external_order_id = 'n-ready';
  update public.orders set source_status = 'IN_CANCEL' where external_order_id = 'n-ready';
  update public.orders set source_status = 'CANCELLED' where external_order_id in ('n-ready', 'n-old-cancel');
  if (select array_agg(o.external_order_id || ':' || n.kind order by o.external_order_id, n.kind) from public.order_notifications n
      join public.orders o on o.id = n.order_id where o.external_order_id like 'n-%')
      is distinct from array['n-ready:new_order', 'n-ready:cancelled', 'n-unpaid:new_order'] then
    raise exception 'Status changes created missing or duplicate notifications';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'b4000000-0000-4000-8000-000000000001';
do $$
declare
  v_key text := repeat('A', 87);
begin
  if (select count(*) from public.get_order_notifications() where unread and external_order_id like 'n-%') <> 3
    or (select count(*) from public.order_notifications) < 3 then
    raise exception 'Warehouse admin cannot read notifications';
  end if;
  perform public.mark_notifications_read(now());
  if exists (select 1 from public.get_order_notifications() where unread) then
    raise exception 'Notifications are still unread';
  end if;
  perform public.save_push_subscription('https://fcm.googleapis.com/fcm/send/fixture', v_key, repeat('B', 22));
  begin
    perform public.save_push_subscription('https://internal.example.test/hook', v_key, repeat('B', 22));
    raise exception 'An unknown push host was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.claim_push_notifications();
    raise exception 'Browser can claim push notifications';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'b4000000-0000-4000-8000-000000000003';
do $$
begin
  if (select count(*) from public.get_order_notifications() where unread and external_order_id like 'n-%') <> 3 then
    raise exception 'Read state is shared between users';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'b4000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.get_order_notifications()) or exists (select 1 from public.order_notifications) then
    raise exception 'Seller can read warehouse notifications';
  end if;
  begin
    perform public.save_push_subscription('https://fcm.googleapis.com/fcm/send/seller', repeat('A', 87), repeat('B', 22));
    raise exception 'Seller can subscribe to warehouse push';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
declare
  v_batch jsonb := public.claim_push_notifications();
begin
  if jsonb_array_length(v_batch->'notifications') < 3
    or not (v_batch->'subscriptions' @> '[{"endpoint":"https://fcm.googleapis.com/fcm/send/fixture"}]') then
    raise exception 'Push batch is incomplete';
  end if;
  if public.claim_push_notifications() is not null then
    raise exception 'Push notifications were claimed twice';
  end if;
end;
$$;
update public.profiles set role = 'guest' where id = 'b4000000-0000-4000-8000-000000000001';
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
  values ('b4000000-0000-4000-8000-0000000000a1', 'n-later', now(), 'READY_TO_SHIP', now(), '[]');
do $$
begin
  if jsonb_array_length(public.claim_push_notifications()->'subscriptions') <> 0 then
    raise exception 'A user without access still receives push';
  end if;
end;
$$;

rollback;
