begin;

create function pg_temp.worker(p_job text) returns uuid language sql security definer as $$
  insert into public.team_members (name, job, created_by) values ('Tes ' || p_job, p_job, (select auth.uid()))
  on conflict (job, lower(name)) do update set active = true returning id;
$$;

insert into auth.users (id, email) values
  ('da000000-0000-4000-8000-000000000001', 'sheet-admin@fixture.invalid'),
  ('da000000-0000-4000-8000-000000000003', 'sheet-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'da000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'da000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('da000000-0000-4000-8000-0000000000a1', 'shopee', 'sheet-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('SHT-JAS', 'Jas', true), ('SHT-CELANA', 'Celana', true);

create function pg_temp.add_order(p_name text, p_age integer, p_sku text, p_quantity integer) returns uuid
language sql security definer as $$
  insert into public.orders (store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items)
  values ('da000000-0000-4000-8000-0000000000a1', p_name, now() - p_age * interval '1 hour', now() + interval '1 day', 'READY_TO_SHIP', now(),
    jsonb_build_array(jsonb_build_object('sku', p_sku, 'product', p_sku, 'quantity', p_quantity))) returning id;
$$;
create function pg_temp.set_quantity(p_order uuid, p_quantity integer) returns void language sql security definer as $$
  update public.orders set items = jsonb_set(items, '{0,quantity}', to_jsonb(p_quantity)) where id = p_order;
$$;
create function pg_temp.cancel_order(p_order uuid) returns void language sql security definer as $$
  update public.orders set source_status = 'CANCELLED' where id = p_order;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'da000000-0000-4000-8000-000000000001';
do $$
declare
  v_first uuid := pg_temp.add_order('sht-1', 9, 'SHT-JAS', 1);
  v_second uuid;
  v_cut uuid;
  v_sheet bigint;
  v_other bigint;
  v_row record;
begin
  perform public.record_stock_movement('SHT-JAS', 'receipt', 10, null);

  -- Daftar ambil: yang tercetak hilang, pesanan baru tetap muncul.
  v_sheet := public.create_picking_sheet(array[v_first]);
  if exists (select 1 from public.get_picking_list() where id = v_first)
    or not exists (select 1 from public.get_picking_marks(array[v_first]) where sheet_id = v_sheet and not changed) then
    raise exception 'Printed order is not marked';
  end if;
  begin
    perform public.create_picking_sheet(array[v_first]);
    raise exception 'Order was printed twice';
  exception when no_data_found then null;
  end;
  v_second := pg_temp.add_order('sht-2', 8, 'SHT-JAS', 2);
  if (select array_agg(id) from public.get_picking_list() where external_order_id like 'sht-%') is distinct from array[v_second] then
    raise exception 'Only the new order should be listed';
  end if;

  -- Isi yang berubah dicetak lagi dan menunjuk cetakan lama.
  perform pg_temp.set_quantity(v_first, 3);
  if (select replaces_sheet from public.get_picking_list() where id = v_first) is distinct from v_sheet then
    raise exception 'Changed order is not listed again';
  end if;
  v_other := public.create_picking_sheet(array[v_first, v_second]);
  if exists (select 1 from public.get_picking_list() where external_order_id like 'sht-%') then
    raise exception 'Reprinted orders are still listed';
  end if;
  perform public.cancel_print_sheet(v_other);
  if (select count(*) from public.get_picking_list() where external_order_id like 'sht-%') <> 2 then
    raise exception 'Cancelled sheet still hides orders';
  end if;
  if (select rows->0->>'external_order_id' from public.get_print_sheet(v_sheet)) <> 'sht-1'
    or (select (rows->0->'items'->0->>'quantity')::integer from public.get_print_sheet(v_sheet)) <> 1 then
    raise exception 'Saved sheet changed with the order';
  end if;

  -- Daftar potong: hanya tambahan setelah cetakan pertama.
  v_cut := pg_temp.add_order('sht-c1', 7, 'SHT-CELANA', 3);
  v_sheet := public.create_cutting_sheet();
  if exists (select 1 from public.get_cutting_list() where sku = 'SHT-CELANA') then
    raise exception 'Printed cuts are still listed';
  end if;
  -- Pesanan lebih lama yang baru masuk tetap ditulis sebagai tambahan.
  perform pg_temp.add_order('sht-c2', 20, 'SHT-CELANA', 2);
  select * into v_row from public.get_cutting_list() where sku = 'SHT-CELANA';
  if v_row.to_cut <> 2 or v_row.orders->0->>'externalOrderId' <> 'sht-c2' or jsonb_array_length(v_row.orders) <> 1 then
    raise exception 'New cuts are wrong: %', row_to_json(v_row);
  end if;
  v_other := public.create_cutting_sheet();

  -- Hasil potong melunasi cetakan terlama tanpa memunculkan barang lagi.
  perform public.record_production('SHT-CELANA', 'cut', 4, pg_temp.worker('cutter'));
  if (select open_quantity from public.get_print_sheets('cutting') where id = v_sheet) <> 0
    or (select open_quantity from public.get_print_sheets('cutting') where id = v_other) <> 1
    or (select quantity from public.get_cutting_marks() where sku = 'SHT-CELANA') <> 1
    or exists (select 1 from public.get_cutting_list() where sku = 'SHT-CELANA') then
    raise exception 'Recorded cuts do not settle sheets';
  end if;
  -- Pesanan tercetak batal: potongannya menutup pesanan baru.
  perform pg_temp.cancel_order(v_cut);
  perform pg_temp.add_order('sht-c3', 1, 'SHT-CELANA', 4);
  if (select to_cut from public.get_cutting_list() where sku = 'SHT-CELANA') is distinct from 1 then
    raise exception 'Cuts of a cancelled order are not reused';
  end if;
  perform public.cancel_print_sheet(v_other);
  if (select to_cut from public.get_cutting_list() where sku = 'SHT-CELANA') is distinct from 2 then
    raise exception 'Cancelled cutting sheet still hides cuts';
  end if;

  begin
    perform 1 from public.print_sheets;
    raise exception 'Sheets are readable directly';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'da000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_print_sheets('picking')) or exists (select 1 from public.get_cutting_marks()) then
    raise exception 'Seller can read print sheets';
  end if;
  begin
    perform public.create_cutting_sheet();
    raise exception 'Seller can print';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
