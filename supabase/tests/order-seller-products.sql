begin;

insert into auth.users (id, email) values
  ('bc000000-0000-4000-8000-000000000001', 'pick-owner@fixture.invalid'), ('bc000000-0000-4000-8000-000000000002', 'pick-seller@fixture.invalid'),
  ('bc000000-0000-4000-8000-000000000003', 'pick-admin@fixture.invalid');
update public.profiles set role = 'owner' where id = 'bc000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'bc000000-0000-4000-8000-000000000002';
update public.profiles set role = 'warehouse_admin' where id = 'bc000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('bc000000-0000-4000-8000-0000000000a1', 'shopee', 'pick-a', 'Toko A'), ('bc000000-0000-4000-8000-0000000000a2', 'shopee', 'pick-b', 'Toko B');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('pck-3in1', '3 in 1', true), ('pck-jas', 'Jas', true), ('pck-rompi', 'Rompi', true);
insert into public.product_components (bundle_sku, component_sku, quantity) values
  ('pck-3in1', 'pck-jas', 1), ('pck-3in1', 'pck-rompi', 1);
insert into public.stock_levels (sku, on_hand) values ('pck-jas', 5), ('pck-rompi', 5);
insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants) values
  ('bc000000-0000-4000-8000-0000000000a1', '1', 'Batik pick', '{}', '[{"id":"1","name":"L","sku":"pck-btk"},{"id":"2","name":"M","sku":"pck-btk-m"}]'),
  ('bc000000-0000-4000-8000-0000000000a2', '2', 'Batik pick B', '{}', '[{"id":"1","name":"L","sku":"pck-btk-b"}]');
insert into public.seller_products (store_id, sku, marked_by) values
  ('bc000000-0000-4000-8000-0000000000a1', 'pck-btk', 'bc000000-0000-4000-8000-000000000001'), ('bc000000-0000-4000-8000-0000000000a2', 'pck-btk-b', 'bc000000-0000-4000-8000-000000000001');
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('bc000000-0000-4000-8000-0000000000b1', 'bc000000-0000-4000-8000-0000000000a1', 'pick-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"pck-3in1","product":"3 in 1","quantity":1}]'),
  ('bc000000-0000-4000-8000-0000000000b2', 'bc000000-0000-4000-8000-0000000000a2', 'pick-2', now(), 'READY_TO_SHIP', now(), '[{"sku":"pck-3in1","product":"3 in 1","quantity":1}]');

do $$
begin
  if wms_private.seller_sku('bc000000-0000-4000-8000-0000000000a1', repeat('Kemeja Batik ', 10) || '1') = wms_private.seller_sku('bc000000-0000-4000-8000-0000000000a1', repeat('Kemeja Batik ', 10) || '2') then
    raise exception 'Long names share one SKU';
  end if;
  if wms_private.seller_sku('bc000000-0000-4000-8000-0000000000a1', 'Batik') = wms_private.seller_sku('bc000000-0000-4000-8000-0000000000a2', 'Batik') then
    raise exception 'Two stores share one SKU';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'bc000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.find_order_products('bc000000-0000-4000-8000-0000000000b1', 'pck')) then
    raise exception 'Seller can search products to correct';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'bc000000-0000-4000-8000-000000000001';
do $$
declare
  v_key text := (select items->0->>'lineKey' from public.get_order_detail('bc000000-0000-4000-8000-0000000000b1'));
  v_bad jsonb;
  v_row record;
begin
  -- Hanya produk bertanda dari toko pesanan. Paket tidak ditawarkan.
  if (select string_agg(sku || ':' || kind, ',' order by sku) from public.find_order_products('bc000000-0000-4000-8000-0000000000b1', 'pck'))
    <> 'pck-btk:marked,pck-jas:warehouse,pck-rompi:warehouse' then
    raise exception 'Search is wrong';
  end if;
  foreach v_bad in array array['[{"sellerSku":"pck-btk-b","quantity":1}]', '[{"sellerSku":"pck-btk-m","quantity":1}]',
    '[{"name":" ","quantity":1}]', '[{"name":"Batik","quantity":0}]', '[{"name":"Batik"}]',
    '[{"name":"Batik L","quantity":1},{"name":"batik l","quantity":1}]']::jsonb[] loop
    begin
      perform public.correct_order_item('bc000000-0000-4000-8000-0000000000b1', v_key, 'x', 'pck-3in1', 1, v_bad);
      raise exception 'Invalid contents were accepted: %', v_bad;
    exception when check_violation or no_data_found then null;
    end;
  end loop;
  if exists (select 1 from public.master_products where supplied_by_seller and sku like 'batik%') then
    raise exception 'A rejected correction left a product behind';
  end if;

  perform public.correct_order_item('bc000000-0000-4000-8000-0000000000b1', v_key, 'Rompi diganti batik', 'pck-3in1', 1,
    '[{"sku":"pck-jas","quantity":1},{"sellerSku":"pck-btk","quantity":1},{"name":"Dasi Merah","quantity":2}]');
  select * into v_row from public.get_packing_queue() where external_order_id = 'pick-1';
  if jsonb_array_length(v_row.items) <> 1 or v_row.items->0->>'sku' <> 'pck-jas'
    or (select string_agg((i->>'product') || '/' || (i->>'sku') || '/' || (i->>'quantity'), ',' order by i->>'product') from jsonb_array_elements(v_row.seller_items) i)
      <> 'Batik pick · L/pck-btk/1,Dasi Merah/dasi-merah/2' then
    raise exception 'Seller goods are wrong: %', v_row;
  end if;
  -- Setelah dipakai, produk yang sama tidak ditawarkan dua kali.
  if (select count(*) from public.find_order_products('bc000000-0000-4000-8000-0000000000b1', 'batik pick')) <> 1
    or exists (select 1 from public.find_order_products('bc000000-0000-4000-8000-0000000000b2', 'dasi merah')) then
    raise exception 'Search offers duplicates or goods of another store';
  end if;
  begin
    perform public.correct_order_item('bc000000-0000-4000-8000-0000000000b2', (select items->0->>'lineKey' from public.get_order_detail('bc000000-0000-4000-8000-0000000000b2')), 'x', 'pck-3in1', 1,
      jsonb_build_array(jsonb_build_object('sku', (select sku from public.master_products where display_name = 'Dasi Merah'), 'quantity', 1)));
    raise exception 'Goods of another store were used';
  exception when no_data_found then null;
  end;
end;
$$;

-- Admin Gudang mengubah pesanan yang sama tanpa akses ke Produk Master.
set local request.jwt.claim.sub = 'bc000000-0000-4000-8000-000000000003';
do $$
declare
  v_key text := (select items->0->>'lineKey' from public.get_order_detail('bc000000-0000-4000-8000-0000000000b1'));
begin
  if exists (select 1 from public.master_products) then
    raise exception 'Warehouse admin can read the product master';
  end if;
  update public.master_products set display_name = 'x' where sku = 'pck-jas';
  if found then
    raise exception 'Warehouse admin can edit the product master';
  end if;
  begin
    perform public.set_product_components('pck-3in1', '[{"sku":"pck-jas","quantity":2}]');
    raise exception 'Warehouse admin can edit default bundle contents';
  exception when insufficient_privilege then null;
  end;
  if (select string_agg(sku, ',' order by sku) from public.find_order_products('bc000000-0000-4000-8000-0000000000b2', 'pck', true))
    <> 'pck-3in1,pck-jas,pck-rompi' then
    raise exception 'SKU search is wrong';
  end if;
  perform public.correct_order_item('bc000000-0000-4000-8000-0000000000b1', v_key, 'Kembali ke rompi', 'pck-3in1', 1,
    '[{"sku":"pck-jas","quantity":1},{"sku":"pck-rompi","quantity":1}]');
  if (select jsonb_array_length(items) from public.get_packing_queue() where external_order_id = 'pick-1') <> 2 then
    raise exception 'Warehouse admin correction was not applied';
  end if;
end;
$$;

rollback;
