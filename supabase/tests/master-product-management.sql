begin;
insert into auth.users (id, email) values
  ('ac010000-0000-4000-8000-000000000001', 'master-owner@fixture.invalid'),
  ('ac010000-0000-4000-8000-000000000002', 'master-admin@fixture.invalid');
update public.profiles set role = 'owner' where id = 'ac010000-0000-4000-8000-000000000001';
update public.profiles set role = 'warehouse_admin' where id = 'ac010000-0000-4000-8000-000000000002';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('ac010000-0000-4000-8000-000000000003', 'shopee', 'master-test', 'Toko');
insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants)
values ('ac010000-0000-4000-8000-000000000003', '1', 'Kemeja', '{}',
  '[{"sku":"mr-a"},{"sku":"mR-b"},{"sku":"MR-C"}]');
insert into public.master_products (sku, display_name, process_in_warehouse)
values ('MR-A','A',true), ('MR-B','B',false), ('MR-P','Paket',true);
insert into public.stock_levels (sku, on_hand) values ('MR-A', 4);
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
values ('ac010000-0000-4000-8000-000000000004','ac010000-0000-4000-8000-000000000003',
  'mixed',now(),'READY_TO_SHIP',now(),
  '[{"sku":"mr-a","product":"A","quantity":1},{"sku":"mR-b","product":"B","quantity":1},{"sku":"MR-C","product":"C","quantity":1}]'),
  ('ac010000-0000-4000-8000-000000000005','ac010000-0000-4000-8000-000000000003',
  'hidden',now(),'READY_TO_SHIP',now(),'[{"sku":"MR-C","product":"C","quantity":1}]');

insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants)
values ('ac010000-0000-4000-8000-000000000003', '2', 'Jas', '{}',
  '[{"sku":"BULK-A","name":"Biru"},{"sku":"mr-a"},{"sku":null}]'),
  ('ac010000-0000-4000-8000-000000000003', '3', 'Celana', '{}',
  '[{"sku":"bulk-a"},{"sku":"BULK-B"}]');

set local role authenticated;
set local request.jwt.claim.sub = 'ac010000-0000-4000-8000-000000000001';
do $$
declare
  shop uuid := 'ac010000-0000-4000-8000-000000000003';
  mixed uuid := 'ac010000-0000-4000-8000-000000000004';
begin
  if (select master_count from public.list_marketplace_catalog(shop, 'Kemeja')) <> 2
    or (select count(*) from public.get_catalog_master_skus((select id from public.marketplace_catalog_products where store_id = shop and external_product_id = '1'))) <> 2 then
    raise exception 'Status varian salah';
  end if;
  if (select sum(total) from public.get_order_group_counts(p_warehouse_only => true)) <> 1
    or (select count(*) from public.get_order_list(p_warehouse_only => true)) <> 1
    or (select items->0->>'sku' from public.get_order_list(p_warehouse_only => true)) <> 'mr-a'
    or (select jsonb_array_length(items) from public.get_order_detail(mixed,true)) <> 1
    or exists (select 1 from public.get_order_list(p_warehouse_only => true, p_search => 'MR-B')) then
    raise exception 'Filter pesanan campuran salah';
  end if;
  if (select demand from public.get_production_board() where sku = 'MR-A') <> 1
    or (public.get_dashboard_summary()->'stages'->>'ready') <> '1'
    or not exists (select 1 from public.get_catalog_master_skus((select id from public.marketplace_catalog_products where store_id = shop and external_product_id = '1')) s where s = 'mr-a') then
    raise exception 'Pencocokan SKU lintas kapitalisasi gagal';
  end if;
  if public.convert_catalog_to_master(shop, array(select id from public.marketplace_catalog_products
    where store_id = shop and external_product_id in ('2','3')), true) <> '{"created":2,"skipped":3}'::jsonb then
    raise exception 'Jumlah hasil konversi salah';
  end if;
  if (select count(*) from public.master_products where lower(sku) like 'bulk-%' and process_in_warehouse) <> 2
    or (select display_name from public.master_products where sku = 'MR-A') <> 'A' then
    raise exception 'Konversi massal gagal';
  end if;
  if public.convert_catalog_to_master(shop, array(select id from public.marketplace_catalog_products
    where store_id = shop and external_product_id in ('2','3')), false) <> '{"created":0,"skipped":5}'::jsonb then
    raise exception 'Konversi ulang menghasilkan duplikat';
  end if;
  update public.master_products set process_in_warehouse = false, supplied_by_seller = true
    where lower(sku) in ('bulk-a', 'bulk-b');
  if (select count(*) from public.master_products where lower(sku) like 'bulk-%' and supplied_by_seller) <> 2 then
    raise exception 'Kategori seller gagal';
  end if;
  update public.master_products set process_in_warehouse = true, supplied_by_seller = false
    where lower(sku) in ('bulk-a', 'bulk-b');
  begin
    update public.master_products set process_in_warehouse = false, supplied_by_seller = true
      where lower(sku) in ('bulk-a', 'mr-a');
    raise exception 'SKU dengan stok dialihkan';
  exception when check_violation then null;
  end;
  if (select count(*) from public.master_products where lower(sku) like 'bulk-%' and process_in_warehouse) <> 2 then
    raise exception 'Perubahan kategori sebagian';
  end if;
  if public.import_master_products('[{"sku":"mr-a","name":"Lain","category":"Barang seller"}]')->0->>'issue' <> 'SKU sudah terdaftar'
    or public.import_master_products('[{"sku":"NEW","name":"Baru","category":"Nonaktif"},{"sku":"new","name":"Baru","category":"Nonaktif"}]')->1->>'issue' <> 'SKU berulang di file' then
    raise exception 'Duplikat impor master tidak dikenali';
  end if;
  begin
    perform public.import_master_products('[{"sku":"NEW","name":"Baru","category":"Diproses gudang"},{"sku":"MR-A","name":"Lain","category":"Barang seller"}]', true);
    raise exception 'Impor menimpa SKU lama';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.master_products where sku = 'NEW') then
    raise exception 'Impor master tersimpan sebagian';
  end if;
  perform public.import_master_products('[{"sku":"NEW","name":"Baru","category":"Diproses gudang"},{"sku":"NEW-S","name":"Seller","category":"Barang seller"}]', true);
  if not exists (select 1 from public.master_products where sku = 'NEW' and process_in_warehouse)
    or not exists (select 1 from public.master_products where sku = 'NEW-S' and supplied_by_seller) then
    raise exception 'Kategori impor salah';
  end if;
  perform public.set_product_components('MR-P','[{"sku":"MR-A","quantity":1}]');
  begin
    perform public.save_master_product('MR-A','mr-b','A',null,true,false,null);
    raise exception 'SKU duplikat diterima';
  exception when unique_violation then null;
  end;
  perform public.save_master_product('MR-A','MR-C','C',null,true,false,null);
  if not exists (select 1 from public.product_components where component_sku = 'MR-C')
    or (select count(*) from public.get_order_list(p_warehouse_only => true)) <> 2 then
    raise exception 'Relasi paket atau pesanan tidak diperbarui';
  end if;
  begin
    perform public.delete_master_products(array['MR-B','MR-C']);
    raise exception 'SKU terpakai terhapus';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.delete_master_products(array['MR-B','ABSENT']);
    raise exception 'Pilihan usang diterima';
  exception when no_data_found then null;
  end;
  if public.delete_master_products(array['MR-B','BULK-B']) <> 2 then
    raise exception 'Jumlah penghapusan salah';
  end if;
  if (select master_count from public.list_marketplace_catalog(shop, 'Kemeja')) <> 1 then
    raise exception 'Status katalog belum berubah';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'ac010000-0000-4000-8000-000000000002';
do $$
begin
  begin
    perform public.delete_master_products(array['MR-P']);
    raise exception 'Admin gudang dapat menghapus master';
  exception when no_data_found then null;
  end;
  begin
    perform public.import_master_products('[{"sku":"TEST","name":"Tes","category":"Nonaktif"}]', true);
    raise exception 'Admin gudang dapat mengimpor master';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
do $$
begin
  if not exists(select 1 from public.stock_levels where sku = 'MR-C' and on_hand = 4)
    or not exists(select 1 from public.master_products where sku = 'MR-P')
    or (select items->0->>'sku' from public.orders where external_order_id = 'mixed') <> 'mr-a' then
    raise exception 'Stok, master atau SKU sumber berubah keliru';
  end if;
end;
$$;
rollback;
