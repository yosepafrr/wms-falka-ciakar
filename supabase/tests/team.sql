begin;

insert into auth.users (id, email) values
  ('dd000000-0000-4000-8000-000000000001', 'team-owner@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000002', 'team-hanca@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000003', 'team-finishing@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000004', 'team-admin@fixture.invalid'),
  ('dd000000-0000-4000-8000-000000000005', 'team-seller@fixture.invalid');
update public.profiles set role = 'owner' where id = 'dd000000-0000-4000-8000-000000000001';
update public.profiles set role = 'pic_hanca' where id = 'dd000000-0000-4000-8000-000000000002';
update public.profiles set role = 'pic_finishing' where id = 'dd000000-0000-4000-8000-000000000003';
update public.profiles set role = 'warehouse_admin' where id = 'dd000000-0000-4000-8000-000000000004';
update public.profiles set role = 'seller' where id = 'dd000000-0000-4000-8000-000000000005';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('dd000000-0000-4000-8000-0000000000a1', 'shopee', 'team-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('TEAM-JAS', 'Jas', true);
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('dd000000-0000-4000-8000-0000000000b1', 'dd000000-0000-4000-8000-0000000000a1', 'team-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"TEAM-JAS","product":"Jas","quantity":5}]');

create function pg_temp.act_as(p_number integer) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'dd000000-0000-4000-8000-00000000000' || p_number, true);
$$;
-- Menjalankan perintah yang harus ditolak dengan kode galat tertentu.
create function pg_temp.rejects(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'Not rejected: %', p_sql;
exception when others then
  if sqlstate <> p_state then
    raise exception 'Wrong rejection % for %: %', sqlstate, p_sql, sqlerrm;
  end if;
end;
$$;
create function pg_temp.levels() returns text language sql as $$
  select string_agg(concat_ws(':', stage, sewer_name, quantity, rework), ',' order by stage, sewer_name)
  from public.get_sewer_levels() where sku = 'TEAM-JAS';
$$;

set local role authenticated;
do $$
declare
  v_cutter uuid;
  v_asep uuid;
  v_dadang uuid;
  v_sheet bigint;
  v_picking bigint;
  v_board record;
begin
  perform pg_temp.act_as(1);
  v_cutter := public.add_team_member('  Ujang ', 'cutter');
  v_asep := public.add_team_member('Asep', 'sewer');
  v_dadang := public.add_team_member('Dadang', 'sewer');
  if (select name from public.get_team_members() where id = v_cutter) <> 'Ujang' or (select count(*) from public.get_team_pics() where name like 'team-%') <> 2 then
    raise exception 'Team list is wrong';
  end if;
  perform pg_temp.rejects($q$select public.add_team_member('asep', 'sewer')$q$, '23505');
  perform pg_temp.rejects($q$select public.add_team_member(' ', 'sewer')$q$, '23514');

  -- PIC Hanca: potong, serahkan, setor. Tidak mengubah tim, finishing, atau data gudang lain.
  perform pg_temp.act_as(2);
  perform pg_temp.rejects($q$select public.add_team_member('Lain', 'sewer')$q$, '42501');
  perform pg_temp.rejects($q$select public.record_production('TEAM-JAS', 'cut', 5)$q$, '23514');
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 5, %L)', 'TEAM-JAS', 'cut', v_asep), '23514');
  perform public.create_cutting_sheet();
  perform public.record_production('TEAM-JAS', 'cut', 5, v_cutter);
  v_sheet := public.create_sewing_sheet();
  perform public.set_print_sheet_check(v_sheet, 'TEAM-JAS', true, 'dd000000-0000-4000-8000-0000000000b1');
  perform public.record_production('TEAM-JAS', 'start_sewing', 3, v_asep);
  perform public.record_production('TEAM-JAS', 'start_sewing', 1, v_dadang);
  if pg_temp.levels() is distinct from 'sewing:Asep:3:0,sewing:Dadang:1:0' or (select sewing from public.get_team_members() where id = v_asep) <> 3 then
    raise exception 'Sewing is not tracked per sewer: %', pg_temp.levels();
  end if;
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 2, %L)', 'TEAM-JAS', 'finish_sewing', v_dadang), '23514');
  perform public.record_production('TEAM-JAS', 'finish_sewing', 3, v_asep);
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 1, %L)', 'TEAM-JAS', 'finish', v_asep), '42501');
  perform pg_temp.rejects($q$select public.create_picking_sheet(array['dd000000-0000-4000-8000-0000000000b1'::uuid])$q$, '42501');
  perform pg_temp.rejects($q$select public.record_stock_movement('TEAM-JAS', 'receipt', 1, null)$q$, '42501');
  if exists (select 1 from public.get_packing_queue()) or exists (select 1 from public.get_picking_list())
    or exists (select 1 from public.orders) or exists (select 1 from public.get_print_sheets('picking')) then
    raise exception 'PIC Hanca can read warehouse data';
  end if;

  -- PIC Finishing: hanya finishing. Yang gagal kembali ke penjahit yang sama dengan alasan.
  perform pg_temp.act_as(3);
  if pg_temp.levels() is distinct from 'finishing:Asep:3:0' then
    raise exception 'PIC Finishing sees the wrong goods: %', pg_temp.levels();
  end if;
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 1, %L)', 'TEAM-JAS', 'rework', v_asep), '23514');
  perform public.record_production('TEAM-JAS', 'rework', 1, v_asep, 'Kancing lepas');
  perform public.record_production('TEAM-JAS', 'finish', 2, v_asep);
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 1, %L)', 'TEAM-JAS', 'start_sewing', v_asep), '42501');
  if exists (select 1 from public.get_sewing_queue()) or exists (select 1 from public.get_cutting_list())
    or exists (select 1 from public.get_team_members()) or exists (select 1 from public.get_print_sheets('sewing'))
    or exists (select 1 from public.orders) or exists (select 1 from public.get_print_sheet_checks(v_sheet)) then
    raise exception 'PIC Finishing can read other data';
  end if;

  perform pg_temp.act_as(4);
  if pg_temp.levels() is distinct from 'sewing:Asep:1:1,sewing:Dadang:1:0'
    or (select rework_note from public.get_sewer_levels() where rework = 1) <> 'Kancing lepas' then
    raise exception 'Rework is wrong: %', pg_temp.levels();
  end if;
  select rak, finishing, sewing, cut into v_board from public.get_production_board() where sku = 'TEAM-JAS';
  if v_board is distinct from row(2, 0, 2, 1) then
    raise exception 'Totals differ from sewer details: %', v_board;
  end if;
  -- Perbaikan bukan penyerahan baru, jadi satu potongan di daftar jahit tetap terbuka.
  if (select open_quantity from public.get_print_sheets('sewing') where id = v_sheet) <> 1 then
    raise exception 'Rework settled the sewing sheet';
  end if;
  perform public.record_production('TEAM-JAS', 'finish_sewing', 1, v_asep);
  if pg_temp.levels() is distinct from 'sewing:Dadang:1:0,finishing:Asep:1:0' then
    raise exception 'Repaired goods are wrong: %', pg_temp.levels();
  end if;
  perform pg_temp.rejects($q$select public.add_team_member('Lain', 'sewer')$q$, '42501');

  -- Anggota nonaktif tidak bisa diberi barang baru, tetapi tetap bisa menyetor.
  perform pg_temp.act_as(1);
  perform public.update_team_member(v_dadang, 'Dadang S', false);
  perform pg_temp.act_as(2);
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 1, %L)', 'TEAM-JAS', 'start_sewing', v_dadang), '23514');
  perform public.record_production('TEAM-JAS', 'finish_sewing', 1, v_dadang);

  v_picking := null;
  perform pg_temp.act_as(4);
  perform public.record_stock_movement('TEAM-JAS', 'receipt', 5, null);
  v_picking := public.create_picking_sheet(array['dd000000-0000-4000-8000-0000000000b1'::uuid]);
  perform pg_temp.act_as(2);
  perform pg_temp.rejects(format('select public.cancel_print_sheet(%s)', v_picking), 'P0002');
  perform pg_temp.rejects(format('select public.set_print_sheet_check(%s, %L, true)', v_picking, 'TEAM-JAS'), 'P0002');
  if exists (select 1 from public.get_print_sheet(v_picking)) then
    raise exception 'PIC Hanca can read a picking sheet';
  end if;

  perform pg_temp.act_as(5);
  if exists (select 1 from public.get_team_members()) or exists (select 1 from public.get_sewer_levels()) or exists (select 1 from public.get_production_board()) then
    raise exception 'Seller can read the team';
  end if;
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 1, %L)', 'TEAM-JAS', 'cut', v_cutter), '42501');
  perform pg_temp.rejects('select 1 from public.team_members', '42501');
  perform pg_temp.rejects('select 1 from public.sewer_levels', '42501');
end;
$$;

rollback;
