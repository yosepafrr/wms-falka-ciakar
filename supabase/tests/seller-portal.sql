begin;

insert into auth.users (id, email) values
  ('d1000000-0000-4000-8000-000000000001', 'seller-one@fixture.invalid'),
  ('d1000000-0000-4000-8000-000000000002', 'seller-two@fixture.invalid'),
  ('d1000000-0000-4000-8000-000000000003', 'seller-admin@fixture.invalid'),
  ('d1000000-0000-4000-8000-000000000004', 'seller-warehouse@fixture.invalid');

insert into public.profiles (id, role) values
  ('d1000000-0000-4000-8000-000000000001', 'seller'),
  ('d1000000-0000-4000-8000-000000000002', 'seller'),
  ('d1000000-0000-4000-8000-000000000003', 'super_admin'),
  ('d1000000-0000-4000-8000-000000000004', 'warehouse_admin')
on conflict (id) do update set role = excluded.role;

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('e1000000-0000-4000-8000-000000000001', 'shopee', 'seller-shop-1', 'Toko Seller Satu'),
  ('e1000000-0000-4000-8000-000000000002', 'tiktok', 'seller-shop-2', 'Toko Seller Dua');

insert into public.master_products (sku, display_name, process_in_warehouse) values ('SLR-A', 'Kemeja seller', true);

insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('f1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'seller-1-wait', now() - interval '1 hour', 'READY_TO_SHIP', now(), '[{"sku":"SLR-A","product":"A","quantity":2}]'),
  ('f1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'seller-1-pack', now() - interval '2 hours', 'READY_TO_SHIP', now(), '[{"sku":"SLR-A","product":"A","quantity":1}]'),
  ('f1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000002', 'seller-2-wait', now(), 'AWAITING_SHIPMENT', now(), '[{"sku":"SLR-A","product":"A","quantity":5}]'),
  ('f1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000001', 'seller-1-outside', now() - interval '3 hours', 'READY_TO_SHIP', now(), '[{"sku":"BUKAN-GUDANG","product":"B","quantity":1}]');

update public.orders set source_status = 'PROCESSED', packages = jsonb_build_array(jsonb_build_object('id', external_order_id))
  where external_order_id in ('seller-1-pack');
set local role authenticated;

set local request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000001';
do $$
begin
  begin
    perform public.set_store_seller('e1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001');
    raise exception 'Seller can assign a store';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000003';
do $$
begin
  perform public.set_store_seller('e1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001');
  perform public.set_store_seller('e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002');
  begin
    perform public.set_store_seller('e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000004');
    raise exception 'A non-seller account can own a store';
  exception when check_violation then null;
  end;
  if (select count(*) from public.list_seller_accounts() where email like 'seller-%') <> 2 then
    raise exception 'Seller account list is wrong';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000004';
do $$
begin
  perform public.record_stock_movement('SLR-A', 'receipt', 6, null);
  perform public.mark_label_printed('f1000000-0000-4000-8000-000000000002', 'seller-1-pack');
  perform public.pack_order('f1000000-0000-4000-8000-000000000002');
end;
$$;

set local request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000001';
do $$
begin
  -- Rak 5 setelah packing 1. Cadangan 2 + 5 = 7. Tersedia −2.
  if (select available from public.get_seller_stock('SLR-A')) <> -2 then
    raise exception 'Seller available stock is wrong';
  end if;
  if exists (select 1 from public.get_seller_orders('all') where external_order_id = 'seller-2-wait') then
    raise exception 'Seller can see orders from another seller';
  end if;
  if (select external_order_id from public.get_seller_orders('waiting')) <> 'seller-1-wait'
    or (select external_order_id from public.get_seller_orders('packed')) <> 'seller-1-pack' then
    raise exception 'Seller packing status filter is wrong';
  end if;
  if (select production_stage from public.get_seller_orders('waiting')) is distinct from 'ready' then
    raise exception 'Older seller order is not ready to pack';
  end if;
  if (select packing_status from public.get_seller_orders('all') where external_order_id = 'seller-1-outside')
      is distinct from 'not_warehouse' then
    raise exception 'Order without warehouse products is not marked separately';
  end if;
  if (select row(waiting_orders, packed_orders, store_count) from public.get_seller_summary()) <> row(1, 1, 1) then
    raise exception 'Seller summary is wrong';
  end if;
  if exists (select 1 from public.get_stock_levels()) or exists (select 1 from public.get_packing_queue()) then
    raise exception 'Seller can read warehouse-only data';
  end if;
  if exists (select 1 from public.orders) then
    raise exception 'Seller can read the orders table directly';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'd1000000-0000-4000-8000-000000000002';
do $$
begin
  if (select production_stage from public.get_seller_orders('waiting')) is distinct from 'queue' then
    raise exception 'Newer order from another store is not queued for production first come first served';
  end if;
end;
$$;

rollback;
