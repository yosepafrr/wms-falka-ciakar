begin;

insert into auth.users (id, email) values
  ('b3000000-0000-4000-8000-000000000001', 'ship-admin@fixture.invalid'),
  ('b3000000-0000-4000-8000-000000000002', 'ship-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'b3000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'b3000000-0000-4000-8000-000000000002';

-- Tenggat dihitung menurut tanggal WIB (UTC+7).
do $$
begin
  if wms_private.due_status('2026-12-22 23:30+07', 'ready', '2026-12-22 00:05+07') is distinct from 'today'
    or wms_private.due_status('2026-12-23 00:30+07', 'ready', '2026-12-22 23:59+07') is not null
    or wms_private.due_status('2026-12-23 00:30+07', 'packed', '2026-12-23 00:01+07') is distinct from 'today'
    or wms_private.due_status('2026-12-22 23:30+07', 'arranged', '2026-12-23 00:01+07') is distinct from 'overdue'
    or wms_private.due_status('2026-12-22 23:30+07', 'shipped', '2026-12-22 10:00+07') is not null
    or wms_private.due_status('2026-12-22 23:30+07', 'cancelled', '2026-12-22 10:00+07') is not null
    or wms_private.due_status(null, 'ready', now()) is not null then
    raise exception 'Shipping deadline status is wrong';
  end if;
end;
$$;

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b3000000-0000-4000-8000-0000000000a1', 'shopee', 'ship-shop', 'Toko Kirim');
insert into wms_private.marketplace_authorizations (id, platform, external_account_id, encrypted_tokens) values
  ('b3000000-0000-4000-8000-0000000000c1', 'shopee', 'ship-shop', 'sealed');
insert into wms_private.marketplace_store_links (store_id, authorization_id) values
  ('b3000000-0000-4000-8000-0000000000a1', 'b3000000-0000-4000-8000-0000000000c1');
insert into wms_private.marketplace_events (id, store_id, delivery_key, external_order_id, status, claim_id, lease_until) values
  ('b3000000-0000-4000-8000-0000000000e1', 'b3000000-0000-4000-8000-0000000000a1', 'k1', 'ship-1', 'processing',
    'b3000000-0000-4000-8000-0000000000f1', now() + interval '1 minute'),
  ('b3000000-0000-4000-8000-0000000000e2', 'b3000000-0000-4000-8000-0000000000a1', 'k2', 'ship-1', 'processing',
    'b3000000-0000-4000-8000-0000000000f2', now() + interval '1 minute');

select public.complete_marketplace_event('b3000000-0000-4000-8000-0000000000e1', 'b3000000-0000-4000-8000-0000000000f1',
  'PROCESSED', now() - interval '1 day', now() - interval '1 hour', '[{"sku":"X","product":"X","quantity":1}]',
  jsonb_build_object('shipBy', now() - interval '1 minute', 'cancelBy', now() + interval '1 day', 'buyerMessage', ' Tolong cepat ', 'shippingService', 'Reguler',
    'shippingCarrier', 'SPX Standard', 'packages', '[{"id":"PKG1","trackingNumber":"SPXID1","carrier":"SPX Standard"},{"id":"PKG2","trackingNumber":null,"carrier":null}]'::jsonb));
-- Worker lama tidak mengirim detail pengiriman dan tidak boleh menghapusnya.
select public.complete_marketplace_event('b3000000-0000-4000-8000-0000000000e2', 'b3000000-0000-4000-8000-0000000000f2',
  'PROCESSED', now() - interval '1 day', now(), '[{"sku":"X","product":"X","quantity":2}]');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items, ship_by) values
  ('b3000000-0000-4000-8000-0000000000a1', 'ship-later', now() - interval '3 days', 'READY_TO_SHIP', now(), '[]', now() + interval '3 days'),
  ('b3000000-0000-4000-8000-0000000000a1', 'ship-none', now() - interval '4 days', 'READY_TO_SHIP', now(), '[]', null);

-- Paket gabungan: ship-mate satu paket dengan ship-1, ship-gone sudah batal, dan ship-other memakai ID sama di toko lain.
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b3000000-0000-4000-8000-0000000000a2', 'shopee', 'ship-shop-2', 'Toko Lain');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages) values
  ('b3000000-0000-4000-8000-0000000000a1', 'ship-mate', now() - interval '5 days', 'PROCESSED', now(), '[]', '[{"id":"PKG1"}]'),
  ('b3000000-0000-4000-8000-0000000000a1', 'ship-gone', now() - interval '6 days', 'CANCELLED', now(), '[]', '[{"id":"PKG1"}]'),
  ('b3000000-0000-4000-8000-0000000000a2', 'ship-other', now() - interval '7 days', 'PROCESSED', now(), '[]', '[{"id":"PKG1"}]');

-- Waktu pembatalan otomatis tersimpan dan tidak dihapus worker lama.
do $$
begin
  if (select cancel_by from public.orders where external_order_id = 'ship-1') is distinct from now() + interval '1 day' then
    raise exception 'Automatic cancellation time was lost';
  end if;
end;
$$;

create temporary table mates on commit drop as
  select id, external_order_id from public.orders where external_order_id in ('ship-mate', 'ship-gone', 'ship-other');
grant select on mates to authenticated;
create temporary table target on commit drop as select id from public.orders where external_order_id = 'ship-1';
grant select on target to authenticated;
do $$
begin
  if public.get_label_request((select id from target), 'PKG1') @> '{"arranged":true,"trackingNumber":"SPXID1","encryptedTokens":"sealed"}' is not true
    or public.get_label_request((select id from target), 'LAIN') is not null then
    raise exception 'Label request is wrong';
  end if;
  perform public.request_order_refresh((select id from target));
  perform public.request_order_refresh((select id from target));
  if (select count(*) from wms_private.marketplace_events where delivery_key like 'refresh:%') <> 1 then
    raise exception 'Order refresh is queued twice';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'b3000000-0000-4000-8000-000000000001';
do $$
declare
  v_detail record;
begin
  select * into v_detail from public.get_order_detail((select id from target));
  if v_detail.buyer_message <> 'Tolong cepat' or v_detail.due_status <> 'overdue' or v_detail.shipping_carrier <> 'SPX Standard'
    or not v_detail.can_print or (v_detail.items->0->>'quantity')::integer <> 2 then
    raise exception 'Shipping details are wrong: %', to_jsonb(v_detail);
  end if;
  if (select array_agg(external_order_id) from public.get_order_list(p_store_id => 'b3000000-0000-4000-8000-0000000000a1', p_sort => 'deadline'))
      <> array['ship-1', 'ship-later', 'ship-gone', 'ship-mate', 'ship-none'] then
    raise exception 'Deadline sort is wrong';
  end if;
  if (select external_order_id from public.get_order_list(p_search => 'spxid1')) <> 'ship-1' then
    raise exception 'Tracking number search is wrong';
  end if;

  perform public.mark_label_printed((select id from target), 'PKG1');
  perform public.mark_label_printed((select id from target), 'PKG1');
  select * into v_detail from public.get_order_detail((select id from target));
  if (v_detail.packages->0->>'printCount')::integer <> 2 or (v_detail.packages->1->>'printCount')::integer <> 0 then
    raise exception 'Print status is not tracked per package';
  end if;
  if v_detail.packages->0->'combinedOrders' <> (
      select jsonb_build_array(jsonb_build_object('id', id, 'externalOrderId', external_order_id)) from mates where external_order_id = 'ship-mate'
    ) or v_detail.packages->1->'combinedOrders' <> '[]' then
    raise exception 'Combined orders are wrong: %', v_detail.packages;
  end if;
  select * into v_detail from public.get_order_detail((select id from mates where external_order_id = 'ship-mate'));
  if (v_detail.packages->0->>'printCount')::integer <> 2 or v_detail.packages->0->>'printedAt' is null
    or v_detail.packages->0->'combinedOrders'->0->>'externalOrderId' <> 'ship-1' then
    raise exception 'Print status is not shared by the combined order: %', v_detail.packages;
  end if;
  perform public.mark_label_printed((select id from mates where external_order_id = 'ship-mate'), 'PKG1');
  if (select (l.packages->0->>'printCount')::integer from public.get_order_list(p_search => 'ship-1') l) <> 3 then
    raise exception 'A print from the combined order is not counted in the list';
  end if;
  select * into v_detail from public.get_order_detail((select id from mates where external_order_id = 'ship-other'));
  if (v_detail.packages->0->>'printCount')::integer <> 0 or v_detail.packages->0->'combinedOrders' <> '[]' then
    raise exception 'Another store shares the package: %', v_detail.packages;
  end if;
  begin
    perform public.mark_label_printed((select id from target), 'LAIN');
    raise exception 'An unknown package was marked as printed';
  exception when no_data_found then null;
  end;
  begin
    perform public.get_label_request((select id from target), 'PKG1');
    raise exception 'Browser can read marketplace tokens';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'b3000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.get_order_detail((select id from target))) then
    raise exception 'Seller can open the warehouse order detail';
  end if;
  begin
    perform public.mark_label_printed((select id from target), 'PKG1');
    raise exception 'Seller can change the print status';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
