begin;

insert into auth.users (id, email) values
  ('b9000000-0000-4000-8000-000000000001', 'goods-owner@fixture.invalid'),
  ('b9000000-0000-4000-8000-000000000002', 'goods-admin@fixture.invalid'),
  ('b9000000-0000-4000-8000-000000000003', 'goods-seller@fixture.invalid'),
  ('b9000000-0000-4000-8000-000000000004', 'goods-other@fixture.invalid');
update public.profiles set role = 'owner' where id = 'b9000000-0000-4000-8000-000000000001';
update public.profiles set role = 'warehouse_admin' where id = 'b9000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller'
  where id in ('b9000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000004');
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b9000000-0000-4000-8000-0000000000a1', 'shopee', 'goods-a', 'Toko A'),
  ('b9000000-0000-4000-8000-0000000000a2', 'shopee', 'goods-b', 'Toko B');
insert into public.store_sellers (store_id, seller_id) values
  ('b9000000-0000-4000-8000-0000000000a1', 'b9000000-0000-4000-8000-000000000003'),
  ('b9000000-0000-4000-8000-0000000000a2', 'b9000000-0000-4000-8000-000000000004');
insert into public.master_products (sku, display_name, process_in_warehouse, supplied_by_seller) values
  ('GDS-SET', 'Jas dan batik', true, false), ('GDS-JAS', 'Jas', true, false), ('GDS-BTK', 'Batik', false, true);

-- b1: paket ×2 dan batik satuan. b2: jas dan baris tanpa SKU. b3: hanya barang seller.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('b9000000-0000-4000-8000-0000000000b1', 'b9000000-0000-4000-8000-0000000000a1', 'goods-1', now() - interval '3 hours', 'READY_TO_SHIP', now(),
    '[{"sku":"GDS-SET","product":"Paket","quantity":2,"productId":"1"},{"sku":"GDS-BTK","product":"Batik","quantity":1,"productId":"2"}]'),
  ('b9000000-0000-4000-8000-0000000000b2', 'b9000000-0000-4000-8000-0000000000a1', 'goods-2', now() - interval '2 hours', 'READY_TO_SHIP', now(),
    '[{"sku":"GDS-JAS","product":"Jas","quantity":1,"productId":"3"},{"sku":null,"product":"Dasi","quantity":1,"productId":"4"}]'),
  ('b9000000-0000-4000-8000-0000000000b3', 'b9000000-0000-4000-8000-0000000000a1', 'goods-3', now() - interval '1 hour', 'READY_TO_SHIP', now(),
    '[{"sku":"GDS-BTK","product":"Batik","quantity":1,"productId":"2"}]');

update public.orders set source_status = 'PROCESSED', packages = jsonb_build_array(jsonb_build_object('id', external_order_id))
  where external_order_id in ('goods-1', 'goods-2');
set local role authenticated;
set local request.jwt.claim.sub = 'b9000000-0000-4000-8000-000000000001';
do $$
begin
  perform public.set_product_components('GDS-SET', '[{"sku":"GDS-JAS","quantity":1},{"sku":"GDS-BTK","quantity":1}]');
  if (select process_in_warehouse from public.master_products where sku = 'GDS-BTK') then
    raise exception 'A seller component became warehouse goods';
  end if;
  begin
    update public.master_products set supplied_by_seller = false where sku = 'GDS-BTK';
    raise exception 'A component lost its source';
  exception when check_violation then null;
  end;
  begin
    update public.master_products set process_in_warehouse = true where sku = 'GDS-BTK';
    raise exception 'A product has two sources';
  exception when check_violation then null;
  end;
  begin
    update public.master_products set process_in_warehouse = false, supplied_by_seller = true where sku = 'GDS-SET';
    raise exception 'A bundle became seller goods';
  exception when check_violation then null;
  end;
  begin
    perform public.set_product_components('GDS-BTK', '[{"sku":"GDS-JAS","quantity":1}]');
    raise exception 'Seller goods became a bundle';
  exception when check_violation then null;
  end;
  perform public.record_stock_movement('GDS-JAS', 'receipt', 5);
  begin
    update public.master_products set process_in_warehouse = false, supplied_by_seller = true where sku = 'GDS-JAS';
    raise exception 'Stocked goods became seller goods';
  exception when check_violation then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'b9000000-0000-4000-8000-000000000002';
do $$
declare
  v_b1 uuid := 'b9000000-0000-4000-8000-0000000000b1';
  v_b2 uuid := 'b9000000-0000-4000-8000-0000000000b2';
  v_row record;
  v_key text;
begin
  select * into v_row from public.get_packing_queue() where id = v_b1;
  if v_row.items->0->>'sku' <> 'GDS-JAS' or jsonb_array_length(v_row.items) <> 1 or v_row.short_quantity <> 0 then
    raise exception 'Seller goods reached the warehouse queue: %', v_row.items;
  end if;
  if jsonb_array_length(v_row.seller_items) <> 1 or v_row.seller_items->0->>'key' <> 'GDS-BTK'
    or (v_row.seller_items->0->>'quantity')::integer <> 3 or not (v_row.seller_items->0->>'registered')::boolean then
    raise exception 'Seller goods are wrong: %', v_row.seller_items;
  end if;
  if exists (select 1 from public.get_packing_queue() where external_order_id = 'goods-3')
    or exists (select 1 from public.get_production_board() where sku = 'GDS-BTK') then
    raise exception 'Seller goods entered packing or production alone';
  end if;
  begin
    perform public.pack_order(v_b1);
    raise exception 'Packed without the seller goods';
  exception when check_violation then
    if sqlerrm not like 'Seller goods%' then raise; end if;
  end;
  begin
    perform public.set_seller_item_received(v_b1, 'GDS-JAS', true);
    raise exception 'Warehouse goods were received from the seller';
  exception when no_data_found then null;
  end;
  begin
    perform public.set_seller_item_received('b9000000-0000-4000-8000-0000000000b3', 'GDS-BTK', true);
    raise exception 'An order outside the warehouse was received';
  exception when no_data_found then null;
  end;

  -- Baris tanpa SKU juga harus diperiksa.
  select seller_items->0->>'key' into v_key from public.find_packing_package('goods-2');
  if v_key not like 'line:_%' or (select (seller_items->0->>'registered')::boolean from public.get_order_detail(v_b2)) then
    raise exception 'A line without SKU is not shown: %', v_key;
  end if;
  perform public.set_seller_item_received(v_b2, v_key, true);
  perform public.mark_label_printed(v_b2, 'goods-2');
  perform public.pack_order(v_b2);

  perform public.set_seller_item_received(v_b1, 'GDS-BTK', true);
  perform public.set_seller_item_received(v_b1, 'GDS-BTK', false);
  perform public.set_seller_item_received(v_b1, 'GDS-BTK', true);
end;
$$;

-- Jumlah bertambah setelah diterima: penerimaan lama tidak cukup.
reset role;
update public.orders set items = jsonb_set(items, '{1,quantity}', '2') where id = 'b9000000-0000-4000-8000-0000000000b1';
set local role authenticated;
do $$
begin
  perform public.pack_order('b9000000-0000-4000-8000-0000000000b1');
  raise exception 'Packed with too few seller goods';
exception when check_violation then
  if sqlerrm not like 'Seller goods%' then raise; end if;
end;
$$;

set local request.jwt.claim.sub = 'b9000000-0000-4000-8000-000000000003';
do $$
begin
  if (select array_agg(external_order_id) from public.get_seller_goods()) is distinct from array['goods-1'] then
    raise exception 'Seller list is wrong';
  end if;
  if (select available from public.get_seller_stock('GDS-SET')) <> 2 then
    raise exception 'Bundle availability counts seller goods';
  end if;
  begin
    perform public.set_seller_item_received('b9000000-0000-4000-8000-0000000000b1', 'GDS-BTK', true);
    raise exception 'A seller confirmed the receipt';
  exception when insufficient_privilege then null;
  end;
end;
$$;
set local request.jwt.claim.sub = 'b9000000-0000-4000-8000-000000000004';
do $$
begin
  if exists (select 1 from public.get_seller_goods()) then
    raise exception 'Another seller can read the goods';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'b9000000-0000-4000-8000-000000000002';
do $$
begin
  perform public.set_seller_item_received('b9000000-0000-4000-8000-0000000000b1', 'GDS-BTK', true);
  perform public.mark_label_printed('b9000000-0000-4000-8000-0000000000b1', 'goods-1');
  perform public.pack_order('b9000000-0000-4000-8000-0000000000b1');
  begin
    perform public.set_seller_item_received('b9000000-0000-4000-8000-0000000000b1', 'GDS-BTK', false);
    raise exception 'A packed order was changed';
  exception when check_violation then null;
  end;
end;
$$;

rollback;
