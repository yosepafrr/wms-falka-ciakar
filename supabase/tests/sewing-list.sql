begin;

create function pg_temp.worker(p_job text) returns uuid language sql security definer as $$
  insert into public.team_members (name, job, created_by) values ('Tes ' || p_job, p_job, (select auth.uid()))
  on conflict (job, lower(name)) do update set active = true returning id;
$$;

insert into auth.users (id, email) values
  ('dc000000-0000-4000-8000-000000000001', 'sew-admin@fixture.invalid'),
  ('dc000000-0000-4000-8000-000000000003', 'sew-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'dc000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'dc000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('dc000000-0000-4000-8000-0000000000a1', 'shopee', 'sew-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('SEW-JAS', 'Jas', true);

create function pg_temp.add_order(p_name text, p_age integer, p_quantity integer) returns uuid
language sql security definer as $$
  insert into public.orders (store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items)
  values ('dc000000-0000-4000-8000-0000000000a1', p_name, now() - p_age * interval '1 hour', now() + interval '1 day', 'READY_TO_SHIP', now(),
    jsonb_build_array(jsonb_build_object('sku', 'SEW-JAS', 'product', 'x', 'quantity', p_quantity))) returning id;
$$;
create function pg_temp.swap_slot(p_order uuid, p_slot uuid) returns void language sql security definer as $$
  insert into public.order_stock_slots (order_id, sku, slot_order_id, quantity, ahead)
  values (p_order, 'SEW-JAS', p_slot, 1, true), (p_slot, 'SEW-JAS', p_order, 1, false);
$$;
create function pg_temp.listed() returns text language sql as $$
  select string_agg(external_order_id || ':' || quantity, ',') from public.get_sewing_list() where sku = 'SEW-JAS';
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000001';
do $$
declare
  v_a uuid := pg_temp.add_order('sew-a', 9, 1);
  v_b uuid := pg_temp.add_order('sew-b', 8, 2);
  v_c uuid;
  v_sheet bigint;
  v_other bigint;
begin
  if pg_temp.listed() is not null then
    raise exception 'Uncut goods are listed for sewing';
  end if;
  perform public.create_cutting_sheet();
  perform public.record_production('SEW-JAS', 'cut', 3, pg_temp.worker('cutter'));
  if pg_temp.listed() is distinct from 'sew-a:1,sew-b:2' then
    raise exception 'Sewing list is wrong: %', pg_temp.listed();
  end if;

  -- Yang tercetak hilang, tambahan baru tetap muncul walau pesanannya lebih lama.
  v_sheet := public.create_sewing_sheet();
  if pg_temp.listed() is not null then
    raise exception 'Printed lines are still listed';
  end if;
  begin
    perform public.create_sewing_sheet();
    raise exception 'Empty sheet was printed';
  exception when no_data_found then null;
  end;
  v_c := pg_temp.add_order('sew-c', 20, 1);
  perform public.record_production('SEW-JAS', 'cut', 1, pg_temp.worker('cutter'));
  if pg_temp.listed() is distinct from 'sew-c:1' then
    raise exception 'New sewing line is wrong: %', pg_temp.listed();
  end if;
  if (select string_agg(external_order_id, ',') from public.get_sewing_queue() where sku = 'SEW-JAS') <> 'sew-c,sew-a,sew-b' then
    raise exception 'Sewing queue order changed';
  end if;

  -- SKU sama di dua pesanan dicentang terpisah dan tidak mengubah produksi.
  perform public.set_print_sheet_check(v_sheet, 'SEW-JAS', true, v_a);
  perform public.set_print_sheet_check(v_sheet, 'SEW-JAS', true, v_a);
  if (select array_agg(order_id) from public.get_print_sheet_checks(v_sheet)) is distinct from array[v_a]
    or (select sewing from public.get_production_board() where sku = 'SEW-JAS') <> 0 then
    raise exception 'Sewing check is wrong';
  end if;
  perform public.set_print_sheet_check(v_sheet, 'SEW-JAS', false, v_a);
  if exists (select 1 from public.get_print_sheet_checks(v_sheet)) then
    raise exception 'Sewing check cannot be removed';
  end if;
  begin
    perform public.set_print_sheet_check(v_sheet, 'SEW-JAS', true, v_c);
    raise exception 'Order outside the sheet was checked';
  exception when no_data_found then null;
  end;
  begin
    perform public.set_print_sheet_check(v_sheet, 'SEW-JAS', true);
    raise exception 'Sewing check without an order was accepted';
  exception when no_data_found then null;
  end;

  -- Mulai jahit melunasi daftar jahit saja, cetakan terlama lebih dulu.
  v_other := public.create_sewing_sheet();
  perform public.record_production('SEW-JAS', 'start_sewing', 3, pg_temp.worker('sewer'));
  if (select open_quantity from public.get_print_sheets('sewing') where id = v_sheet) <> 0
    or (select open_quantity from public.get_print_sheets('sewing') where id = v_other) <> 1
    or pg_temp.listed() is not null then
    raise exception 'Started sewing does not settle sheets';
  end if;
  perform public.cancel_print_sheet(v_other);
  if pg_temp.listed() is distinct from 'sew-b:1' then
    raise exception 'Cancelled sheet still hides sewing: %', pg_temp.listed();
  end if;

  -- Cetakan jahit tidak mengurangi daftar potong.
  perform public.create_sewing_sheet();
  perform pg_temp.add_order('sew-d', 2, 1);
  if (select to_cut from public.get_cutting_list() where sku = 'SEW-JAS') is distinct from 1 then
    raise exception 'Sewing sheet hides cuts';
  end if;

  -- Pesanan yang didahulukan naik di antrian jahit.
  v_a := pg_temp.add_order('sew-e', 1, 1);
  perform public.record_production('SEW-JAS', 'cut', 2, pg_temp.worker('cutter'));
  perform public.record_production('SEW-JAS', 'start_sewing', 1, pg_temp.worker('sewer'));
  if pg_temp.listed() is distinct from 'sew-d:1,sew-e:1' then
    raise exception 'Unexpected order before priority: %', pg_temp.listed();
  end if;
  perform pg_temp.swap_slot(v_a, (select order_id from public.get_sewing_list() where external_order_id = 'sew-d'));
  if pg_temp.listed() is distinct from 'sew-e:1,sew-d:1' or
    (select string_agg(external_order_id, ',') from public.get_sewing_queue() where sku = 'SEW-JAS') <> 'sew-e,sew-d' then
    raise exception 'Prioritized order does not move up: %', pg_temp.listed();
  end if;

  perform set_config('request.jwt.claim.sub', 'dc000000-0000-4000-8000-000000000003', true);
  if exists (select 1 from public.get_sewing_list()) then
    raise exception 'Seller can read the sewing list';
  end if;
  begin
    perform public.create_sewing_sheet();
    raise exception 'Seller can print the sewing list';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
