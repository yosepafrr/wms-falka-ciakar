begin;

create function pg_temp.worker() returns uuid language sql security definer as $$
  insert into public.team_members (name, job, created_by) values ('Tes Batal Jahit', 'sewer', (select auth.uid()))
  on conflict (job, lower(name)) do update set active = true returning id;
$$;
create function pg_temp.rejects(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'Accepted: %', p_sql;
exception when others then
  if sqlstate <> p_state then raise exception '% gave % %', p_sql, sqlstate, sqlerrm; end if;
end;
$$;
create function pg_temp.board(p_sku text) returns text language sql as $$
  select concat_ws('/', cut, sewing, finishing, rak) from public.get_production_board() where sku = p_sku;
$$;

insert into auth.users (id, email) values ('a7000000-0000-4000-8000-000000000001', 'undo-warehouse@fixture.invalid');
insert into public.profiles (id, role) values ('a7000000-0000-4000-8000-000000000001', 'warehouse_admin')
on conflict (id) do update set role = excluded.role;
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('UND-A', 'Barang batal', true), ('UND-B', 'Pesanan dan stok', true), ('UND-C', 'Perbaikan', true), ('UND-D', 'Belum dipotong', true);
insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('a7000000-0000-4000-8000-0000000000aa', 'shopee', 'undo-shop', 'Toko Batal');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('a7000000-0000-4000-8000-0000000000aa', 'undo-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"UND-B","product":"B","quantity":3}]');

set local role authenticated;
set local request.jwt.claim.sub = 'a7000000-0000-4000-8000-000000000001';

do $$
declare
  v_sewer uuid := pg_temp.worker();
  v_request uuid;
  v_cut uuid;
  v_start uuid;
  v_submit uuid;
  v_finish uuid;
  v_rework uuid;
begin
  if not exists (select 1 from public.get_cut_options('und-') where sku = 'UND-A') then
    raise exception 'Warehouse SKU cannot be picked for manual cutting';
  end if;
  v_request := public.add_cut_request('und-a', 5);
  if (select row(sku, remaining) from public.get_cut_requests() where id = v_request) <> row('UND-A'::text, 5) then
    raise exception 'Manual cut request is not queued';
  end if;

  -- Potong tanpa tukang potong, mengurangi antrian manual.
  v_cut := public.record_production('UND-A', 'cut', 3, p_cut_request_id => v_request);
  if (select remaining from public.get_cut_requests() where id = v_request) <> 2 or pg_temp.board('UND-A') <> '3/0/0/0' then
    raise exception 'Manual cut is not recorded';
  end if;
  perform public.cancel_production(v_cut);
  if (select remaining from public.get_cut_requests() where id = v_request) <> 5
    or exists (select 1 from public.get_production_history('cut') where id = v_cut)
    or coalesce(pg_temp.board('UND-A'), '0/0/0/0') <> '0/0/0/0' then
    raise exception 'Cancelling a cut does not restore the queue';
  end if;
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_cut), '23514');

  v_cut := public.record_production('UND-A', 'cut', 5, p_cut_request_id => v_request);
  if exists (select 1 from public.get_cut_requests() where id = v_request) then
    raise exception 'Finished cut request stays in the queue';
  end if;
  v_start := public.record_production('UND-A', 'start_sewing', 5, v_sewer);
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_cut), '23514');
  v_submit := public.record_production('UND-A', 'finish_sewing', 5, v_sewer);
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_start), '23514');
  v_rework := public.record_production('UND-A', 'rework', 2, v_sewer, 'kancing lepas');
  if (select rework from public.get_sewer_levels() where sku = 'UND-A' and stage = 'sewing') <> 2 then
    raise exception 'Rework is not flagged';
  end if;
  perform public.cancel_production(v_rework);
  if pg_temp.board('UND-A') <> '0/0/5/0' then raise exception 'Cancelling rework does not return goods'; end if;

  -- Perbaikan yang disetor lagi tetap bertanda perbaikan setelah setorannya dibatalkan.
  perform public.record_production('UND-A', 'rework', 2, v_sewer, 'kancing lepas');
  v_rework := public.record_production('UND-A', 'finish_sewing', 2, v_sewer);
  perform public.cancel_production(v_rework);
  if (select row(quantity, rework, rework_note) from public.get_sewer_levels() where sku = 'UND-A' and stage = 'sewing')
    <> row(2, 2, 'kancing lepas'::text) then
    raise exception 'Rework flag is lost after cancelling a submission';
  end if;
  perform public.record_production('UND-A', 'finish_sewing', 2, v_sewer);

  v_finish := public.record_production('UND-A', 'finish', 5, v_sewer);
  if pg_temp.board('UND-A') is not null and pg_temp.board('UND-A') <> '0/0/0/5' then
    raise exception 'Finishing does not stock the goods';
  end if;
  perform public.cancel_production(v_finish);
  if pg_temp.board('UND-A') <> '0/0/5/0' or exists (select 1 from public.get_finishing_history() where id = v_finish) then
    raise exception 'Cancelling finishing does not pull goods off the shelf';
  end if;

  v_finish := public.record_production('UND-A', 'finish', 5, v_sewer);
  perform public.record_stock_movement('UND-A', 'issue', 3, 'terpakai');
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_finish), '23514');

  v_request := public.add_cut_request('UND-A', 1);
  perform public.cancel_cut_request(v_request);
  if exists (select 1 from public.get_cut_requests() where id = v_request) then
    raise exception 'Cancelled cut request stays in the queue';
  end if;
  perform pg_temp.rejects(format('select public.record_production(%L, %L, 1, p_cut_request_id => %L)', 'UND-A', 'cut', v_request), '23514');
  perform pg_temp.rejects('select public.add_cut_request(''TIDAK-ADA'', 1)', 'P0002');

  -- Barang yang sedang diperbaiki tidak boleh kembali menjadi potongan.
  perform public.record_production('UND-C', 'cut', 3);
  v_start := public.record_production('UND-C', 'start_sewing', 3, v_sewer);
  perform public.record_production('UND-C', 'finish_sewing', 3, v_sewer);
  perform public.record_production('UND-C', 'rework', 3, v_sewer, 'kancing lepas');
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_start), '23514');

  -- Pesanan 3 dan stok 10: potong 10 dari antrian manual menutup pesanan dulu dan menyisakan 3.
  perform public.create_cutting_sheet();
  v_request := public.add_cut_request('UND-B', 10);
  v_cut := public.record_production('UND-B', 'cut', 10, p_cut_request_id => v_request);
  if (select to_cut from public.get_production_board() where sku = 'UND-B') <> 0
    or (select remaining from public.get_cut_requests() where id = v_request) <> 3
    or exists (select 1 from public.get_cutting_marks() where sku = 'UND-B') then
    raise exception 'Manual cut hides pieces that still have to be cut';
  end if;
  perform public.cancel_production(v_cut);
  if (select to_cut from public.get_production_board() where sku = 'UND-B') <> 3
    or (select remaining from public.get_cut_requests() where id = v_request) <> 10
    or (select quantity from public.get_cutting_marks() where sku = 'UND-B') <> 3 then
    raise exception 'Cancelling a manual cut does not restore the order queue';
  end if;

  perform public.cancel_cut_request(public.add_cut_request('UND-D', 1));
end;
$$;

-- Antrian yang dihapus sebelum dipotong tidak menahan penghapusan master.
reset role;
delete from public.master_products where sku = 'UND-D';
set local role authenticated;

set local request.jwt.claim.sub = 'a7000000-0000-4000-8000-0000000000ff';
do $$
begin
  perform pg_temp.rejects('select public.add_cut_request(''UND-A'', 1)', '42501');
  if exists (select 1 from public.get_production_history('rack')) then
    raise exception 'History is visible without access';
  end if;
end;
$$;

rollback;
