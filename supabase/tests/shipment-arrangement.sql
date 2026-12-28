begin;

insert into auth.users (id, email) values
  ('d5000000-0000-4000-8000-000000000001', 'arrange-admin@fixture.invalid'),
  ('d5000000-0000-4000-8000-000000000002', 'arrange-owner@fixture.invalid'),
  ('d5000000-0000-4000-8000-000000000003', 'arrange-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd5000000-0000-4000-8000-000000000001';
update public.profiles set role = 'owner' where id = 'd5000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id = 'd5000000-0000-4000-8000-000000000003';

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d5000000-0000-4000-8000-0000000000a1', 'tiktok', 'arrange-shop', 'Toko Atur');
insert into wms_private.marketplace_authorizations (id, platform, external_account_id, encrypted_tokens) values
  ('d5000000-0000-4000-8000-0000000000c1', 'tiktok', 'arrange-shop', 'sealed');
insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000c1', 'cipher');
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages) values
  ('d5000000-0000-4000-8000-0000000000b1', 'd5000000-0000-4000-8000-0000000000a1', 'arr-1', now(), 'AWAITING_SHIPMENT', now(), '[]', '[{"id":"P1"}]'),
  ('d5000000-0000-4000-8000-0000000000b2', 'd5000000-0000-4000-8000-0000000000a1', 'arr-2', now(), 'AWAITING_SHIPMENT', now(), '[]', '[{"id":"P1"}]'),
  ('d5000000-0000-4000-8000-0000000000b3', 'd5000000-0000-4000-8000-0000000000a1', 'arr-3', now(), 'AWAITING_COLLECTION', now(), '[]', '[{"id":"P3"}]');

create function pg_temp.start(p_order text, p_package text, p_user text) returns jsonb language sql as $$
  select public.begin_shipment(('d5000000-0000-4000-8000-0000000000' || p_order)::uuid, p_package,
    ('d5000000-0000-4000-8000-00000000000' || p_user)::uuid, '{"method":"default"}');
$$;

-- Tanpa izin toko, permintaan ditolak dan tidak tercatat.
do $$
begin
  if pg_temp.start('b1', 'P1', '1')->>'code' is distinct from 'shipping_disabled'
    or (public.get_shipment_request('d5000000-0000-4000-8000-0000000000b1', 'P1')->>'enabled')::boolean
    or exists (select 1 from public.shipment_arrangements where store_id = 'd5000000-0000-4000-8000-0000000000a1') then
    raise exception 'Shipment is not blocked by default';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'd5000000-0000-4000-8000-000000000001';
do $$
begin
  begin
    perform public.set_store_shipping('d5000000-0000-4000-8000-0000000000a1', true);
    raise exception 'Warehouse admin can enable shipping';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.begin_shipment('d5000000-0000-4000-8000-0000000000b1', 'P1', 'd5000000-0000-4000-8000-000000000001', '{}');
    raise exception 'Browser can start a shipment directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.shipment_arrangements;
    raise exception 'Browser can read shipment requests';
  exception when insufficient_privilege then null;
  end;
end;
$$;
set local request.jwt.claim.sub = 'd5000000-0000-4000-8000-000000000002';
select public.set_store_shipping('d5000000-0000-4000-8000-0000000000a1', true);
do $$
begin
  if not exists (select 1 from public.get_shipping_stores() where store_id = 'd5000000-0000-4000-8000-0000000000a1') then
    raise exception 'Enabled store is not listed';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'd5000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_shipping_stores()) then raise exception 'Seller can read shipping access'; end if;
end;
$$;
reset role;

do $$
declare
  v_id uuid;
begin
  if public.get_shipment_request('d5000000-0000-4000-8000-0000000000b1', 'P1')
      @> '{"ready":true,"enabled":true,"shopCipher":"cipher","encryptedTokens":"sealed"}' is not true
    or public.get_shipment_request('d5000000-0000-4000-8000-0000000000b1', 'LAIN') is not null then
    raise exception 'Shipment request is wrong';
  end if;
  if pg_temp.start('b1', 'P1', '3')->>'code' is distinct from 'forbidden'
    or pg_temp.start('b1', 'P3', '1')->>'code' is distinct from 'package_not_found'
    or pg_temp.start('b3', 'P3', '1')->>'code' is distinct from 'not_ready' then
    raise exception 'Shipment checks are wrong';
  end if;

  -- Penolakan marketplace boleh langsung dicoba lagi, sedangkan hasil yang belum pasti tidak.
  v_id := (pg_temp.start('b1', 'P1', '1')->>'id')::uuid;
  if pg_temp.start('b2', 'P1', '1')->>'code' is distinct from 'already_requested' then
    raise exception 'Combined package can be shipped twice';
  end if;
  perform public.finish_shipment(v_id, 'failed', 'Ditolak');
  v_id := (pg_temp.start('b2', 'P1', '1')->>'id')::uuid;
  if v_id is null then raise exception 'Rejected shipment cannot be retried'; end if;
  perform public.finish_shipment(v_id, 'unknown', null);
  if pg_temp.start('b1', 'P1', '1')->>'code' is distinct from 'already_requested' then
    raise exception 'Uncertain shipment can be repeated immediately';
  end if;
  -- Hasil akhir tidak dapat ditimpa.
  perform public.finish_shipment(v_id, 'failed', 'x');
  if (select status from public.shipment_arrangements where id = v_id) <> 'unknown' then
    raise exception 'Finished shipment was overwritten';
  end if;
  -- Dua pesanan di paket itu masing-masing diambil ulang dua kali per permintaan.
  if (select count(*) from wms_private.marketplace_events where delivery_key like 'ship:' || v_id || ':%') <> 4 then
    raise exception 'Order refresh is not queued for the whole package';
  end if;
end;
$$;

-- Pengajuan batal Shopee tidak memberi izin untuk mengatur pengiriman.
reset role;
insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('d5000000-0000-4000-8000-0000000000a2', 'shopee', 'arrange-shopee', 'Toko Shopee');
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
values ('d5000000-0000-4000-8000-0000000000b4', 'd5000000-0000-4000-8000-0000000000a2',
  'arr-4', now(), 'IN_CANCEL', now(), '[]', '[{"id":"P4"}]');
set local role authenticated;
set local request.jwt.claim.sub = 'd5000000-0000-4000-8000-000000000002';
select public.set_store_shipping('d5000000-0000-4000-8000-0000000000a2', true);
reset role;
do $$
begin
  if pg_temp.start('b4', 'P4', '1')->>'code' is distinct from 'not_ready' then
    raise exception 'Pending Shopee cancellation must block shipment';
  end if;
end;
$$;

rollback;
