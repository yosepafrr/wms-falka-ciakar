begin;

insert into auth.users (id, email) values
  ('dd000000-0000-4000-8000-000000000001', 'man-admin@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000002', 'man-hanca@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000003', 'man-seller@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000004', 'man-super@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000005', 'man-other@fixture.invalid');
update public.profiles set role = 'seller', display_name = 'Seller Lain' where id = 'dd000000-0000-4000-8000-000000000005';
update public.profiles set role = 'warehouse_admin' where id = 'dd000000-0000-4000-8000-000000000001';
update public.profiles set role = 'pic_hanca' where id = 'dd000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller', display_name = 'Seller Uji' where id = 'dd000000-0000-4000-8000-000000000003';
update public.profiles set role = 'super_admin' where id = 'dd000000-0000-4000-8000-000000000004';
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('MAN-A', 'Jas', true), ('MAN-B', 'Celana', true), ('MAN-SET', 'Setelan', true), ('MAN-OFF', 'Dasi', false);
insert into public.product_components (bundle_sku, component_sku, quantity) values ('MAN-SET', 'MAN-A', 1), ('MAN-SET', 'MAN-B', 1);

create function pg_temp.fails(p_sql text, p_message text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm not like '%' || p_message || '%' then raise exception 'Expected "%", got "%"', p_message, sqlerrm; end if;
    return;
  end;
  raise exception 'Expected failure: %', p_sql;
end;
$$;
create function pg_temp.on_hand(p_sku text) returns integer language sql security definer as $$ select on_hand from public.stock_levels where sku = p_sku; $$;
create function pg_temp.claim() returns jsonb language sql security definer as $$ select public.claim_push_notifications(); $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
do $$
begin
  -- Hanya seller dan peran gudang yang boleh membuat, memilih penyerahan, dan menutup.
    perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000002', true);
    perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), '[{"sku":"MAN-A","quantity":1}]')$q$, 'access');
    perform pg_temp.fails($q$select public.cancel_manual_order(gen_random_uuid(), 'x')$q$, 'access');
    perform pg_temp.fails($q$select public.complete_manual_order(gen_random_uuid())$q$, 'access');
    perform pg_temp.fails($q$select public.set_manual_delivery(gen_random_uuid(), 'pickup')$q$, 'access');
    if exists (select 1 from public.find_manual_order_products('MAN')) then raise exception 'Products leaked'; end if;
end;
$$;

set local request.jwt.claim.sub = 'dd000000-0000-4000-8000-000000000001';
do $$
declare
  v_day text := to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD');
  v_a uuid := 'dd000000-0000-4000-8000-0000000000a1';
  v_b uuid := 'dd000000-0000-4000-8000-0000000000a2';
  v_number text;
  v_before integer := (public.get_dashboard_summary()->'daily'->6->>'manual')::integer;
begin
  perform pg_temp.fails('select * from public.manual_orders', 'permission denied');
  if (select array_agg(sku) from public.find_manual_order_products('man-')) is distinct from array['MAN-A', 'MAN-B', 'MAN-SET'] then
    raise exception 'Product search is wrong';
  end if;
  perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), '[]')$q$, 'not valid');
  perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), null)$q$, 'not valid');
  perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), '[{"sku":"MAN-A","quantity":0}]')$q$, 'not valid');
  perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), '[{"sku":"MAN-A","quantity":1},{"sku":"MAN-A","quantity":2}]')$q$, 'not valid');
  perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), '[{"sku":"MAN-OFF","quantity":1}]')$q$, 'product was not found');
  perform pg_temp.fails($q$select public.create_manual_order(gen_random_uuid(), '[{"sku":"MAN-A","quantity":1}]', current_date - 3)$q$, 'Ship date');

  select external_order_id into v_number from public.create_manual_order(v_a, '[{"sku":"MAN-SET","quantity":2}]',
    (now() at time zone 'Asia/Jakarta')::date, '  Budi, ambil di toko ');
  if v_number !~ ('^MNL-' || v_day || '-[0-9]{3}$') then raise exception 'Number is wrong: %', v_number; end if;
  -- Kiriman ulang mengembalikan pesanan yang sama.
  if (select external_order_id from public.create_manual_order(v_a, '[{"sku":"MAN-A","quantity":9}]')) <> v_number
    or (select count(*) from public.orders where external_order_id = v_number) <> 1 then raise exception 'Retry duplicated the order'; end if;
  if (select external_order_id from public.create_manual_order(v_b, '[{"sku":"MAN-A","quantity":1}]')) = v_number then
    raise exception 'Numbers are not unique'; end if;

  -- Tampil seperti pesanan lain dan memesan komponen paketnya.
  if not exists (select 1 from public.get_order_list('all', p_platform => 'manual') l where l.id = v_a and l.status_group = 'ready'
      and l.due_status = 'today' and l.has_buyer_message) then raise exception 'List is wrong'; end if;
  if (select string_agg(b.sku || ':' || b.demand || ':' || b.to_cut, ',' order by b.sku) from public.get_production_board() b
      where b.sku like 'MAN-%') is distinct from 'MAN-A:3:3,MAN-B:2:2' then raise exception 'Production demand is wrong'; end if;
  if (select count(*) from public.get_order_notifications() where order_id in (v_a, v_b) and kind = 'new_order') <> 2 then
    raise exception 'Notification is missing'; end if;
  if exists (select 1 from public.marketplace_products where store_id = (select store_id from public.orders where id = v_a)) then
    raise exception 'Manual items reached the marketplace catalogue'; end if;
  if (public.get_dashboard_summary()->'daily'->6->>'manual')::integer <> v_before + 2 then raise exception 'Dashboard is wrong'; end if;

  -- Selesai hanya setelah dipacking, batal hanya sebelum dipacking.
  perform pg_temp.fails(format('select public.complete_manual_order(%L)', v_a), 'not packed');
  perform pg_temp.fails(format('select public.set_manual_delivery(%L, ''pickup'')', v_a), 'not ready');
  perform public.record_stock_movement('MAN-A', 'receipt', 5, null);
  perform public.record_stock_movement('MAN-B', 'receipt', 5, null);
  if (select state from public.find_packing_package(lower(v_number))) <> 'waiting' then raise exception 'Scan is wrong'; end if;
  perform pg_temp.fails(format('select public.pack_order(%L)', v_a), 'not chosen');
  perform public.set_manual_delivery(v_a, 'pickup');
  perform public.pack_order(v_a);
  if pg_temp.on_hand('MAN-A') <> 3 then raise exception 'Stock is wrong'; end if;
  perform pg_temp.fails(format('select public.cancel_manual_order(%L, %L)', v_a, 'Salah'), 'already packed');
  perform public.unpack_order(v_a);
  perform public.pack_order(v_a);
  perform public.complete_manual_order(v_a);
  perform pg_temp.fails(format('select public.complete_manual_order(%L)', v_a), 'already closed');
  perform pg_temp.fails(format('select public.unpack_order(%L)', v_a), 'handed over');
  if (select status_group from public.get_order_detail(v_a)) <> 'completed' then raise exception 'Completion is wrong'; end if;
  if (select state from public.find_return_orders(v_number)) <> 'open' then raise exception 'Completed order cannot be returned'; end if;

  -- Pembatalan melepas stok yang dipesan.
  perform pg_temp.fails(format('select public.cancel_manual_order(%L, %L)', v_b, '  '), 'Reason');
  perform public.cancel_manual_order(v_b, 'Pembeli batal');
  if (select status_group from public.get_order_detail(v_b)) <> 'cancelled'
    or (select cancel_reason from public.get_manual_order(v_b)) <> 'Pembeli batal'
    or exists (select 1 from public.get_production_board() where sku = 'MAN-A' and demand > 0) then raise exception 'Cancellation is wrong'; end if;
end;
$$;

-- Seller: barang kurang masuk antrean potong, lalu memilih penyerahan setelah siap.
set local request.jwt.claim.sub = 'dd000000-0000-4000-8000-000000000003';
do $$
declare
  v_c uuid := 'dd000000-0000-4000-8000-0000000000a3';
  v_d uuid := 'dd000000-0000-4000-8000-0000000000a4';
  v_ship text := 'select public.set_manual_delivery(%L, ''ship'', %L, %L, %L, %L)';
  v_number text;
  v_row record;
begin
  if not exists (select 1 from public.find_manual_order_products('man-a')) then raise exception 'Seller cannot search products'; end if;
  select external_order_id into v_number from public.create_manual_order(v_c, '[{"sku":"MAN-A","quantity":4}]', null, 'Untuk Budi');
  select * into v_row from public.get_seller_orders('waiting') where id = v_c;
  if v_row.platform <> 'manual' or v_row.store_name <> 'Seller Uji' or v_row.production_stage <> 'queue' or v_row.goods_ready
    or v_row.note <> 'Untuk Budi' or v_row.delivery->>'method' is not null then raise exception 'Seller order is wrong: %', v_row; end if;
  if exists (select 1 from public.get_seller_orders('choice')) then raise exception 'Unready order asks for a choice'; end if;
  if (select store_count from public.get_seller_summary()) <> 0 then raise exception 'Manual source counted as a store'; end if;
  perform pg_temp.fails(format('select public.set_manual_delivery(%L, ''pickup'')', v_c), 'not ready');
  if exists (select 1 from public.get_manual_order(v_c)) then raise exception 'Warehouse record leaked'; end if;

  -- Stok bertambah, jadi pesanan minta pilihan dan seller diberi tahu sekali.
  perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000001', true);
  perform public.record_stock_movement('MAN-A', 'receipt', 5, null);
  if (select ready from public.get_packing_queue() where id = v_c) then raise exception 'Order is packable without a choice'; end if;
  perform pg_temp.fails(format('select public.pack_order(%L)', v_c), 'not chosen');
  perform pg_temp.claim();
  perform pg_temp.claim();
  if exists (select 1 from public.get_order_notifications() where order_id = v_c and kind = 'ready') then raise exception 'Warehouse got the seller notice'; end if;

  perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000005', true);
  perform pg_temp.fails(format('select public.set_manual_delivery(%L, ''pickup'')', v_c), 'not found');
  perform pg_temp.fails(format('select public.cancel_manual_order(%L, ''x'')', v_c), 'not found');
  if exists (select 1 from public.get_seller_orders('all')) then raise exception 'Order leaked to another seller'; end if;
  perform public.create_manual_order(v_d, '[{"sku":"MAN-A","quantity":1}]');
  if (select store_name from public.get_seller_orders('all')) <> 'Seller Lain' or (select external_order_id from public.get_seller_orders('all')) = v_number then
    raise exception 'Sellers share a source or number'; end if;

  perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000003', true);
  if (select count(*) from public.get_order_notifications() where order_id = v_c and kind = 'ready') <> 1 then raise exception 'Ready notice is wrong'; end if;
  if (select array_agg(id) from public.get_seller_orders('choice')) is distinct from array[v_c] then raise exception 'Choice list is wrong'; end if;
  perform pg_temp.fails(format(v_ship, v_c, 'Budi', '0812-3456-7890', 'Jl. Mawar No. 1, Bandung', null), 'not complete');
  perform pg_temp.fails(format(v_ship, v_c, ' ', '0812-3456-7890', 'Jl. Mawar No. 1, Bandung', 'dfod'), 'not complete');
  perform pg_temp.fails(format(v_ship, v_c, 'Budi', '0812', 'Jl. Mawar No. 1, Bandung', 'dfod'), 'not complete');
  perform pg_temp.fails(format(v_ship, v_c, 'Budi', '081234567890', 'Jl. 1', 'dfod'), 'not complete');
  perform pg_temp.fails(format(v_ship, v_c, 'Budi', '081234567890', 'Jl. Mawar No. 1, Bandung', 'cash'), 'not complete');
  perform pg_temp.fails(format('select public.set_manual_delivery(%L, ''kurir'')', v_c), 'not valid');
  execute format(v_ship, v_c, ' Budi ', '0812-3456 7890', ' Jl. Mawar No. 1, Bandung ', 'transfer');
  if (select delivery from public.get_seller_orders('waiting') where id = v_c) is distinct from
    '{"method":"ship","recipientName":"Budi","recipientPhone":"081234567890","recipientAddress":"Jl. Mawar No. 1, Bandung","paymentMethod":"transfer"}'::jsonb then
    raise exception 'Recipient is wrong'; end if;
  if exists (select 1 from public.get_seller_orders('choice')) then raise exception 'Choice is still open'; end if;
  -- Mengganti ke ambil sendiri menghapus data penerima.
  perform public.set_manual_delivery(v_c, 'pickup', 'Budi', '081234567890', 'Jl. Mawar No. 1, Bandung', 'dfod');
  if (select delivery->>'recipientName' from public.get_seller_orders('waiting') where id = v_c) is not null then raise exception 'Recipient was kept'; end if;
  execute format(v_ship, v_c, 'Budi', '+6281234567890', 'Jl. Mawar No. 1, Bandung', 'dfod');
  perform pg_temp.fails(format('select public.complete_manual_order(%L)', v_c), 'access');

  perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000001', true);
  if not (select ready and delivery->>'paymentMethod' = 'dfod' from public.get_packing_queue() where id = v_c)
    or (select delivery->>'recipientPhone' from public.find_packing_package(v_number)) <> '+6281234567890'
    or (select delivery->>'method' from public.get_manual_order(v_c)) <> 'ship' then raise exception 'Warehouse cannot see the recipient'; end if;
  perform public.pack_order(v_c);

  perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000003', true);
  perform pg_temp.fails(format('select public.set_manual_delivery(%L, ''pickup'')', v_c), 'already packed');
  perform pg_temp.fails(format('select public.cancel_manual_order(%L, ''x'')', v_c), 'already packed');

  perform set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-000000000005', true);
  perform public.cancel_manual_order(v_d, 'Tidak jadi');
  if (select cancel_reason from public.get_seller_orders('all')) <> 'Tidak jadi' then raise exception 'Seller cancellation is wrong'; end if;
end;
$$;

-- Sumber manual tidak bisa dihubungkan ke seller atau atur pengiriman marketplace.
set local request.jwt.claim.sub = 'dd000000-0000-4000-8000-000000000004';
do $$
declare v_store uuid := (select store_id from public.orders where id = 'dd000000-0000-4000-8000-0000000000a1');
begin
  if exists (select 1 from public.list_store_sellers() where store_id = v_store) then raise exception 'Manual source is assignable'; end if;
  perform pg_temp.fails(format('select public.set_store_seller(%L, %L)', v_store, 'dd000000-0000-4000-8000-000000000003'), 'not found');
  perform pg_temp.fails(format('select public.set_store_shipping(%L, true)', v_store), 'not found');
end;
$$;

-- Pesanan marketplace tidak bisa ditutup lewat RPC ini.
reset role;
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values ('dd000000-0000-4000-8000-0000000000b1', 'tiktok', 'man-t', 'Toko');
insert into public.orders (id, store_id, external_order_id, source_status, ordered_at, source_updated_at, items) values
  ('dd000000-0000-4000-8000-0000000000b2', 'dd000000-0000-4000-8000-0000000000b1', 'man-t1', 'AWAITING_SHIPMENT', now(), now(), '[]');
set local role authenticated;
set local request.jwt.claim.sub = 'dd000000-0000-4000-8000-000000000001';
select pg_temp.fails($q$select public.cancel_manual_order('dd000000-0000-4000-8000-0000000000b2', 'x')$q$, 'not found');

rollback;
