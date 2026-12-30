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

insert into auth.users (id, email) values ('a8000000-0000-4000-8000-000000000001', 'handover-warehouse@fixture.invalid');
insert into public.profiles (id, role) values ('a8000000-0000-4000-8000-000000000001', 'warehouse_admin')
on conflict (id) do update set role = excluded.role;
insert into public.master_products (sku, display_name, process_in_warehouse) values ('HND-A', 'Hanca manual', true), ('HND-B', 'Bukan gudang', false);
insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('a8000000-0000-4000-8000-0000000000aa', 'shopee', 'handover-shop', 'Toko Hanca');
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('a8000000-0000-4000-8000-0000000000aa', 'handover-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"HND-A","product":"A","quantity":3}]');

set local role authenticated;
set local request.jwt.claim.sub = 'a8000000-0000-4000-8000-000000000001';

do $$
declare
  v_sewer uuid := pg_temp.worker();
  v_first uuid;
  v_second uuid;
  v_id uuid;
  v_submit uuid;
begin
  perform public.create_cutting_sheet();
  v_first := public.add_cut_request('HND-A', 4);
  v_second := public.add_cut_request('HND-A', 5);

  -- 10 pcs: 3 untuk pesanan, 4 dan 3 untuk dua antrian manual.
  v_id := public.add_manual_handover('hnd-a', v_sewer, 10);
  if pg_temp.board('HND-A') <> '0/10/0/0'
    or (select to_cut from public.get_production_board() where sku = 'HND-A') <> 0
    or (select quantity from public.get_sewer_levels() where sku = 'HND-A' and sewer_id = v_sewer) <> 10 then
    raise exception 'Manual handover does not reach the sewer';
  end if;
  if exists (select 1 from public.get_cut_requests() where id = v_first)
    or (select remaining from public.get_cut_requests() where id = v_second) <> 2
    or exists (select 1 from public.get_cutting_marks() where sku = 'HND-A') then
    raise exception 'Manual handover leaves pieces in the cut queue';
  end if;
  if exists (select 1 from public.get_production_history('cut') where sku = 'HND-A')
    or not (select manual_handover from public.get_production_history('sewing') where id = v_id) then
    raise exception 'Manual handover history is wrong';
  end if;

  v_submit := public.record_production('HND-A', 'finish_sewing', 10, v_sewer);
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_id), '23514');
  perform public.cancel_production(v_submit);

  -- Potongan lain dengan SKU sama tidak ikut terpakai saat dibatalkan.
  perform public.record_production('HND-A', 'cut', 2);
  perform public.cancel_production(v_id);
  if pg_temp.board('HND-A') <> '2/0/0/0'
    or (select to_cut from public.get_production_board() where sku = 'HND-A') <> 1
    or (select remaining from public.get_cut_requests() where id = v_first) <> 4
    or (select remaining from public.get_cut_requests() where id = v_second) <> 5 then
    raise exception 'Cancelling a manual handover does not restore the queues';
  end if;
  perform pg_temp.rejects(format('select public.cancel_production(%L)', v_id), '23514');

  -- Potongan biasa tetap kembali ke antrian jahit.
  v_id := public.record_production('HND-A', 'start_sewing', 2, v_sewer);
  if (select manual_handover from public.get_production_history('sewing') where id = v_id) then
    raise exception 'Regular handover is marked manual';
  end if;
  perform public.cancel_production(v_id);
  if pg_temp.board('HND-A') <> '2/0/0/0' then raise exception 'Regular handover does not return to cut'; end if;

  perform pg_temp.rejects(format('select public.add_manual_handover(%L, %L, 0)', 'HND-A', v_sewer), '23514');
  perform pg_temp.rejects('select public.add_manual_handover(''HND-A'', null, 1)', '23514');
  perform pg_temp.rejects(format('select public.add_manual_handover(%L, %L, 1)', 'HND-B', v_sewer), 'P0002');
  if pg_temp.board('HND-A') <> '2/0/0/0' then raise exception 'Rejected handover leaves records'; end if;
end;
$$;

-- Potongannya tidak dapat dibatalkan terpisah dari hancanya.
do $$
begin
  perform public.add_manual_handover('HND-A', pg_temp.worker(), 1);
end;
$$;
reset role;
select set_config('test.cut', id::text, true) from public.production_movements
where sku = 'HND-A' and handover_id is not null and cancelled_at is null;
set local role authenticated;
do $$
begin
  perform pg_temp.rejects(format('select public.cancel_production(%L)', current_setting('test.cut')), '23514');
end;
$$;

set local request.jwt.claim.sub = 'a8000000-0000-4000-8000-0000000000ff';
do $$
begin
  perform pg_temp.rejects('select public.add_manual_handover(''HND-A'', null, 1)', '42501');
end;
$$;

rollback;
