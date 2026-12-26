begin;

insert into auth.users (id, email) values
  ('db000000-0000-4000-8000-000000000001', 'check-admin@fixture.invalid'),
  ('db000000-0000-4000-8000-000000000003', 'check-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'db000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'db000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('db000000-0000-4000-8000-0000000000a1', 'shopee', 'check-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('CHK-JAS', 'Jas', true), ('CHK-CELANA', 'Celana', true);
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('db000000-0000-4000-8000-0000000000b1', 'db000000-0000-4000-8000-0000000000a1', 'chk-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"CHK-JAS","product":"Jas","quantity":1}]'),
  ('db000000-0000-4000-8000-0000000000b2', 'db000000-0000-4000-8000-0000000000a1', 'chk-2', now(), 'READY_TO_SHIP', now(), '[{"sku":"CHK-CELANA","product":"Celana","quantity":1}]');

set local role authenticated;
set local request.jwt.claim.sub = 'db000000-0000-4000-8000-000000000001';
do $$
declare
  v_pick bigint;
  v_cut bigint;
begin
  perform public.record_stock_movement('CHK-JAS', 'receipt', 2, null);
  v_pick := public.create_picking_sheet(array['db000000-0000-4000-8000-0000000000b1'::uuid]);
  v_cut := public.create_cutting_sheet();

  perform public.set_print_sheet_check(v_pick, 'CHK-JAS', true);
  perform public.set_print_sheet_check(v_pick, 'CHK-JAS', true);
  perform public.set_print_sheet_check(v_cut, 'CHK-CELANA', true);
  if (select count(*) from public.get_print_sheet_checks(v_pick)) <> 1 or (select count(*) from public.get_print_sheet_checks(v_cut)) <> 1 then
    raise exception 'Checks are not stored';
  end if;
  -- Centang tidak mencatat hasil potong.
  if (select to_cut from public.get_production_board() where sku = 'CHK-CELANA') <> 1 then
    raise exception 'Check changed production';
  end if;
  perform public.set_print_sheet_check(v_pick, 'CHK-JAS', false);
  if exists (select 1 from public.get_print_sheet_checks(v_pick)) then
    raise exception 'Check cannot be removed';
  end if;
  begin
    perform public.set_print_sheet_check(v_pick, 'CHK-CELANA', true);
    raise exception 'Foreign SKU was checked';
  exception when no_data_found then null;
  end;
  perform public.cancel_print_sheet(v_pick);
  begin
    perform public.set_print_sheet_check(v_pick, 'CHK-JAS', true);
    raise exception 'Cancelled sheet was checked';
  exception when no_data_found then null;
  end;
  begin
    perform 1 from public.print_sheet_checks;
    raise exception 'Checks are readable directly';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', 'db000000-0000-4000-8000-000000000003', true);
  if exists (select 1 from public.get_print_sheet_checks(v_cut)) then
    raise exception 'Seller can read checks';
  end if;
  begin
    perform public.set_print_sheet_check(v_cut, 'CHK-CELANA', false);
    raise exception 'Seller can change checks';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
