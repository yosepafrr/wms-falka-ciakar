begin;

create function pg_temp.worker(p_job text) returns uuid language sql security definer as $$
  insert into public.team_members (name, job, created_by) values ('Tes ' || p_job, p_job, (select auth.uid()))
  on conflict (job, lower(name)) do update set active = true returning id;
$$;

insert into auth.users (id, email) values
  ('b1000000-0000-4000-8000-000000000001', 'bundle-owner@fixture.invalid'),
  ('b1000000-0000-4000-8000-000000000002', 'bundle-admin@fixture.invalid');
update public.profiles set role = 'owner' where id = 'b1000000-0000-4000-8000-000000000001';
update public.profiles set role = 'warehouse_admin' where id = 'b1000000-0000-4000-8000-000000000002';

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b1000000-0000-4000-8000-0000000000a1', 'shopee', 'bundle-shop', 'Toko Paket');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('BDL-3IN1', 'Setelan 3 in 1', true), ('BDL-JAS', 'Jas', true), ('BDL-ROMPI', 'Rompi', false), ('BDL-CELANA', 'Celana', true);

set local role authenticated;
set local request.jwt.claim.sub = 'b1000000-0000-4000-8000-000000000002';
do $$
begin
  begin
    perform public.set_product_components('BDL-3IN1', '[{"sku":"BDL-JAS","quantity":1}]');
    raise exception 'Warehouse admin can change a bundle';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'b1000000-0000-4000-8000-000000000001';
select public.set_product_components('BDL-3IN1',
  '[{"sku":"BDL-JAS","quantity":1},{"sku":"BDL-ROMPI","quantity":1},{"sku":"BDL-CELANA","quantity":2}]');
do $$
begin
  if not (select process_in_warehouse from public.master_products where sku = 'BDL-ROMPI') then
    raise exception 'Component was not activated for the warehouse';
  end if;
  begin
    update public.master_products set process_in_warehouse = false where sku = 'BDL-ROMPI';
    raise exception 'An active component was disabled';
  exception when check_violation then null;
  end;
  begin
    perform public.set_product_components('BDL-JAS', '[{"sku":"BDL-CELANA","quantity":1}]');
    raise exception 'A component became a bundle';
  exception when check_violation then null;
  end;
  begin
    perform public.record_stock_movement('BDL-3IN1', 'receipt', 1);
    raise exception 'Bundle received stock';
  exception when check_violation then null;
  end;
  begin
    perform public.record_production('BDL-3IN1', 'cut', 1, pg_temp.worker('cutter'));
    raise exception 'Bundle was cut';
  exception when check_violation then null;
  end;
end;
$$;

reset role;
-- X berisi 2 paket dan 1 jas satuan. Y (lebih baru) berisi 1 jas satuan.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('b1000000-0000-4000-8000-0000000000b1', 'b1000000-0000-4000-8000-0000000000a1', 'bundle-x', now() - interval '2 hours',
    'READY_TO_SHIP', now(), '[{"sku":"BDL-3IN1","product":"Paket","variant":"Navy, L","quantity":2},{"sku":"BDL-JAS","product":"Jas","quantity":1}]'),
  ('b1000000-0000-4000-8000-0000000000b2', 'b1000000-0000-4000-8000-0000000000a1', 'bundle-y', now() - interval '1 hour',
    'READY_TO_SHIP', now(), '[{"sku":"BDL-JAS","product":"Jas","quantity":1}]');
update public.orders set source_status = 'PROCESSED', packages = '[{"id":"bundle-x"}]' where external_order_id = 'bundle-x';
set local role authenticated;

do $$
declare
  v_lines jsonb;
begin
  select jsonb_object_agg(l->>'sku', l->'quantity') into v_lines
    from public.get_order_detail('b1000000-0000-4000-8000-0000000000b1') d, jsonb_array_elements(d.lines) l;
  if v_lines <> '{"BDL-JAS":3,"BDL-ROMPI":2,"BDL-CELANA":4}' then
    raise exception 'Bundle was not split into components: %', v_lines;
  end if;
  if exists (select 1 from public.get_order_detail('b1000000-0000-4000-8000-0000000000b1') d, jsonb_array_elements(d.lines) l
      where l->>'variant' is not null) then
    raise exception 'A component shows the variant of its bundle';
  end if;
  if (select items->0->'components' from public.get_order_list(p_search => 'bundle-x'))
      <> '[{"sku":"BDL-CELANA","product":"Celana","quantity":4},{"sku":"BDL-JAS","product":"Jas","quantity":2},{"sku":"BDL-ROMPI","product":"Rompi","quantity":2}]' then
    raise exception 'Order list does not show bundle components';
  end if;
  if (select to_cut from public.get_production_board() where sku = 'BDL-CELANA') <> 4
    or exists (select 1 from public.get_production_board() where sku = 'BDL-3IN1') then
    raise exception 'Production queue does not use components';
  end if;
  if exists (select 1 from public.get_stock_levels('BDL-3IN1') where sku = 'BDL-3IN1') then
    raise exception 'Bundle is listed as physical stock';
  end if;

  perform public.record_stock_movement('BDL-JAS', 'receipt', 6);
  perform public.record_stock_movement('BDL-ROMPI', 'receipt', 4);
  begin
    perform public.pack_order('b1000000-0000-4000-8000-0000000000b1');
    raise exception 'An incomplete bundle was packed';
  exception when check_violation then null;
  end;
  perform public.record_stock_movement('BDL-CELANA', 'receipt', 7);
  -- Tersedia: jas 6-4=2, rompi 4-2=2, celana 7-4=3 yang cukup untuk satu paket.
  if (select available from public.get_seller_stock('BDL-3IN1') where sku = 'BDL-3IN1') <> 1 then
    raise exception 'Bundle availability is wrong';
  end if;
  perform public.mark_label_printed('b1000000-0000-4000-8000-0000000000b1', 'bundle-x');
  perform public.pack_order('b1000000-0000-4000-8000-0000000000b1');
  if (select on_hand from public.get_stock_levels('BDL-CELANA')) <> 3
    or (select on_hand from public.get_stock_levels('BDL-JAS')) <> 3 then
    raise exception 'Packing did not reduce component stock';
  end if;
  -- BOM yang berubah setelah packing tidak mengubah jumlah yang dikembalikan ke rak.
  perform public.set_product_components('BDL-3IN1', '[{"sku":"BDL-JAS","quantity":1}]');
  perform public.unpack_order('b1000000-0000-4000-8000-0000000000b1');
  if (select on_hand from public.get_stock_levels('BDL-CELANA')) <> 7 then
    raise exception 'Unpacking did not restore component stock';
  end if;
end;
$$;

reset role;
insert into public.master_products (sku, display_name, process_in_warehouse)
values ('BOM-A','Paket A',true), ('BOM-B','Paket B',true), ('BOM-C','Jas',true), ('BOM-D','Celana',true);
set local role authenticated;
set local request.jwt.claim.sub = 'b1000000-0000-4000-8000-000000000001';
do $$
declare
  valid jsonb := '[{"sku":"BOM-A","parts":["BOM-C","BOM-D"]}]';
  invalid jsonb := '[{"sku":"BOM-B","parts":["BOM-C","MISSING"]}]';
begin
  if public.import_product_bom(valid)->0->>'issue' is not null
    or public.import_product_bom(invalid)->0->>'issue' is null then
    raise exception 'Pratinjau BOM salah';
  end if;
  begin
    perform public.import_product_bom(valid || invalid, true);
    raise exception 'BOM tidak valid diterima';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.product_components where bundle_sku = 'BOM-A') then
    raise exception 'Pratinjau atau impor gagal mengubah BOM';
  end if;
  perform public.import_product_bom(valid, true);
  if (select count(*) from public.product_components where bundle_sku = 'BOM-A' and quantity = 1) <> 2
    or public.import_product_bom(valid)->0->>'issue' <> 'BOM sudah ada' then
    raise exception 'BOM tidak tersimpan atau tidak dikenali';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'b1000000-0000-4000-8000-000000000002';
do $$
begin
  perform public.import_product_bom('[{"sku":"BOM-B","parts":["BOM-C","BOM-D"]}]', true);
  raise exception 'Admin gudang dapat mengimpor BOM';
exception when insufficient_privilege then null;
end;
$$;
rollback;
