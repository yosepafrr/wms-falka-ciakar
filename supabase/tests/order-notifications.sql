begin;

insert into auth.users (id, email) values
  ('b4000000-0000-4000-8000-000000000001', 'notify-admin@fixture.invalid'),
  ('b4000000-0000-4000-8000-000000000002', 'notify-seller@fixture.invalid'),
  ('b4000000-0000-4000-8000-000000000003', 'notify-owner@fixture.invalid'),
  ('b4000000-0000-4000-8000-000000000004', 'notify-guest@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'b4000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'b4000000-0000-4000-8000-000000000002';
update public.profiles set role = 'owner' where id = 'b4000000-0000-4000-8000-000000000003';
insert into public.notification_reads (user_id, read_through) values
  ('b4000000-0000-4000-8000-000000000001', now() - interval '1 minute'),
  ('b4000000-0000-4000-8000-000000000003', now() - interval '1 minute');

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b4000000-0000-4000-8000-0000000000a1', 'shopee', 'notify-shop', 'Toko Notif'),
  ('b4000000-0000-4000-8000-0000000000a3', 'tiktok', 'notify-tiktok', 'Toko TikTok');
insert into public.master_products (sku, display_name, process_in_warehouse)
  values ('N-GUDANG', 'Jas', true), ('N-SELLER', 'Dasi', false);
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
  select 'b4000000-0000-4000-8000-0000000000a1', v.id, now(), v.status, now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]'
  from (values ('n-unpaid', 'UNPAID'), ('n-ready', 'READY_TO_SHIP'), ('n-shipped', 'SHIPPED'), ('n-old-cancel', 'CANCELLED')) as v(id, status);

do $$
begin
  if (select array_agg(o.external_order_id || ':' || n.kind) from public.order_notifications n join public.orders o on o.id = n.order_id
      where o.external_order_id like 'n-%') is distinct from array['n-ready:new_order'] then
    raise exception 'First status created the wrong notifications';
  end if;
  insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
  values
    ('b4000000-0000-4000-8000-0000000000a1', 'outside', now(), 'READY_TO_SHIP', now(),
      '[{"sku":"N-SELLER","product":"Dasi","quantity":1},{"sku":"UNKNOWN","product":"Lain","quantity":1}]'),
    ('b4000000-0000-4000-8000-0000000000a3', 'mixed', now(), 'AWAITING_SHIPMENT', now(),
      '[{"sku":"N-SELLER","product":"Dasi","quantity":1},{"sku":"n-gudang","product":"Jas","quantity":1}]');
  if (select array_agg(o.external_order_id) from public.order_notifications n join public.orders o on o.id = n.order_id
      where o.external_order_id in ('outside','mixed')) is distinct from array['mixed'] then
    raise exception 'Filter notifikasi SKU gudang salah';
  end if;
  -- Simulasikan catatan lama sebelum filter berlaku.
  insert into public.order_notifications (order_id, kind)
    select id, 'new_order' from public.orders where external_order_id = 'outside';
  -- Pesanan yang belum masuk Perlu Dikirim tidak memicu notifikasi batal.
  insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
    values
      ('b4000000-0000-4000-8000-0000000000a1', 'n-unpaid-shopee', now(), 'UNPAID', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]'),
      ('b4000000-0000-4000-8000-0000000000a3', 'n-unpaid-tiktok', now(), 'UNPAID', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]'),
      ('b4000000-0000-4000-8000-0000000000a3', 'n-hold-tiktok', now(), 'ON_HOLD', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]');
  update public.orders set source_status = 'CANCELLED'
    where external_order_id in ('n-unpaid-shopee', 'n-unpaid-tiktok', 'n-hold-tiktok');

  update public.orders set source_status = 'READY_TO_SHIP' where external_order_id in ('n-unpaid', 'n-ready');
  update public.orders set source_status = 'PROCESSED' where external_order_id = 'n-ready';
  update public.orders set source_status = 'IN_CANCEL' where external_order_id = 'n-ready';
  if exists (select 1 from public.order_notifications where kind = 'cancelled')
    or not (select cancel_requested from public.orders where external_order_id = 'n-ready') then
    raise exception 'A pending cancellation must only display a warning';
  end if;
  update public.orders set source_status = 'PROCESSED' where external_order_id = 'n-ready';
  if (select cancel_requested from public.orders where external_order_id = 'n-ready') then
    raise exception 'A rejected request must clear the warning';
  end if;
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
  if exists (select 1 from public.get_order_notifications() where external_order_id = 'outside')
    or exists (select 1 from public.order_notifications n join public.orders o on o.id = n.order_id
      where o.external_order_id = 'outside') then
    raise exception 'Riwayat luar gudang terlihat';
  end if;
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
    raise exception 'Seller without a store can read notifications';
  end if;
  perform public.save_push_subscription('https://fcm.googleapis.com/fcm/send/seller', repeat('A', 87), repeat('B', 22));
end;
$$;

-- Seller hanya melihat tokonya sendiri. Riwayat sebelum toko dihubungkan tidak dihitung belum dibaca.
reset role;
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b4000000-0000-4000-8000-0000000000a2', 'shopee', 'notify-seller-shop', 'Toko Seller');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('b4000000-0000-4000-8000-0000000000a2', 's-old', now(), 'READY_TO_SHIP', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]'),
  ('b4000000-0000-4000-8000-0000000000a2', 's-new', now(), 'READY_TO_SHIP', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]');
insert into public.store_sellers (store_id, seller_id, assigned_at) values
  ('b4000000-0000-4000-8000-0000000000a2', 'b4000000-0000-4000-8000-000000000002', now() - interval '1 minute');
insert into public.notification_reads (user_id, read_through)
  values ('b4000000-0000-4000-8000-000000000002', now() - interval '1 day');
update public.order_notifications set created_at = now() - interval '10 minutes'
  where order_id = (select id from public.orders where external_order_id = 's-old');

set local role authenticated;
do $$
begin
  if (select array_agg(external_order_id || ':' || unread order by external_order_id) from public.get_order_notifications())
      is distinct from array['s-new:true', 's-old:false'] then
    raise exception 'Seller notifications are not limited to their store';
  end if;
  if exists (select 1 from public.order_notifications) then
    raise exception 'Seller can read the notification table directly';
  end if;
  perform public.mark_notifications_read(now());
  if exists (select 1 from public.get_order_notifications() where unread) then
    raise exception 'Seller notifications are still unread';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'b4000000-0000-4000-8000-000000000004';
do $$
begin
  if exists (select 1 from public.get_order_notifications()) then
    raise exception 'Guest can read notifications';
  end if;
  begin
    perform public.save_push_subscription('https://fcm.googleapis.com/fcm/send/guest', repeat('A', 87), repeat('B', 22));
    raise exception 'Guest can subscribe to push';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_notifications_read(now());
    raise exception 'Guest can change read state';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
declare
  v_batch jsonb := public.claim_push_notifications();
begin
  if v_batch->'notifications' @> '[{"externalOrderId":"outside"}]'
    or not (v_batch->'notifications' @> '[{"externalOrderId":"mixed"}]') then
    raise exception 'Push tidak mengikuti filter gudang';
  end if;
  if jsonb_array_length(v_batch->'notifications') < 3
    or not (v_batch->'subscriptions' @> '[{"endpoint":"https://fcm.googleapis.com/fcm/send/fixture"}]') then
    raise exception 'Push batch is incomplete';
  end if;
  if v_batch->'subscriptions' @> '[{"endpoint":"https://fcm.googleapis.com/fcm/send/seller"}]'
    or not (v_batch->'sellerSubscriptions' @> '[{"endpoint":"https://fcm.googleapis.com/fcm/send/seller","storeIds":["b4000000-0000-4000-8000-0000000000a2"]}]')
    or not (v_batch->'notifications' @> '[{"externalOrderId":"s-new","storeId":"b4000000-0000-4000-8000-0000000000a2"}]') then
    raise exception 'Seller push is not separated by store';
  end if;
  if public.claim_push_notifications() is not null then
    raise exception 'Push notifications were claimed twice';
  end if;
end;
$$;
update public.profiles set role = 'guest'
  where id in ('b4000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000002');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
  values ('b4000000-0000-4000-8000-0000000000a1', 'n-later', now(), 'READY_TO_SHIP', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]');
do $$
declare
  v_batch jsonb := public.claim_push_notifications();
begin
  if jsonb_array_length(v_batch->'subscriptions') <> 0 or jsonb_array_length(v_batch->'sellerSubscriptions') <> 0 then
    raise exception 'A user without access still receives push';
  end if;
end;
$$;

-- Riwayat masuk tetap berlaku walau pesanan telah berpindah ke Dikirim.
reset role;
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
  values ('b4000000-0000-4000-8000-0000000000a3', 'n-tiktok', now(), 'AWAITING_SHIPMENT', now(), '[{"sku":"n-gudang","product":"Jas","quantity":1}]');
update public.orders set source_status = 'IN_TRANSIT' where external_order_id = 'n-tiktok';
update public.orders set source_status = 'CANCELLED' where external_order_id = 'n-tiktok';
do $$
begin
  if (select count(*) from public.order_notifications n join public.orders o on o.id = n.order_id
      where o.external_order_id = 'n-tiktok' and n.kind = 'cancelled') <> 1 then
    raise exception 'A previously paid order must notify once';
  end if;
end;
$$;
rollback;
