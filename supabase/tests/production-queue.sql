begin;

create function pg_temp.worker(p_job text) returns uuid language sql security definer as $$
  insert into public.team_members (name, job, created_by) values ('Tes ' || p_job, p_job, (select auth.uid()))
  on conflict (job, lower(name)) do update set active = true returning id;
$$;

insert into auth.users (id, email) values ('a2000000-0000-4000-8000-000000000001', 'production-warehouse@fixture.invalid');
insert into public.profiles (id, role) values ('a2000000-0000-4000-8000-000000000001', 'warehouse_admin')
on conflict (id) do update set role = excluded.role;

insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('a2000000-0000-4000-8000-0000000000aa', 'shopee', 'production-shop', 'Toko Produksi');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('PRD-A', 'Kemeja produksi', true);

-- Contoh ADR-013: X (2, terlama), Y (2), Z (3).
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('a2000000-0000-4000-8000-0000000000b1', 'a2000000-0000-4000-8000-0000000000aa', 'prd-x', now() - interval '3 hours', 'READY_TO_SHIP', now(), '[{"sku":"PRD-A","product":"A","quantity":2}]'),
  ('a2000000-0000-4000-8000-0000000000b2', 'a2000000-0000-4000-8000-0000000000aa', 'prd-y', now() - interval '2 hours', 'READY_TO_SHIP', now(), '[{"sku":"PRD-A","product":"A","quantity":2}]'),
  ('a2000000-0000-4000-8000-0000000000b3', 'a2000000-0000-4000-8000-0000000000aa', 'prd-z', now() - interval '1 hour', 'READY_TO_SHIP', now(), '[{"sku":"PRD-A","product":"A","quantity":3}]');

set local role authenticated;
set local request.jwt.claim.sub = 'a2000000-0000-4000-8000-000000000001';

do $$
begin
  if (select to_cut from public.get_production_board() where sku = 'PRD-A') <> 7 then
    raise exception 'Uncovered demand is not queued for cutting';
  end if;

  -- Rak 1 dan dijahit 2.
  perform public.record_stock_movement('PRD-A', 'receipt', 1, null);
  perform public.record_production('PRD-A', 'cut', 2, pg_temp.worker('cutter'));
  if (select row(cut, to_cut, surplus_cut) from public.get_production_board() where sku = 'PRD-A') <> row(2, 4, 0) then
    raise exception 'Cut pieces do not reduce the cutting queue';
  end if;
  if (select array_agg(external_order_id || ':' || quantity order by ordered_at) from public.get_sewing_queue()
      where sku = 'PRD-A') <> array['prd-x:1', 'prd-y:1'] then
    raise exception 'Sewing queue does not follow order priority';
  end if;
  perform public.record_production('PRD-A', 'start_sewing', 2, pg_temp.worker('sewer'));
  if (select row(cut, sewing, to_cut) from public.get_production_board() where sku = 'PRD-A') <> row(0, 2, 4) then
    raise exception 'Starting sewing does not move pieces between stages';
  end if;
  if exists (select 1 from public.get_sewing_queue() where sku = 'PRD-A') then
    raise exception 'Pieces already being sewn are still in the sewing queue';
  end if;
  begin
    perform public.record_production('PRD-A', 'start_sewing', 1, pg_temp.worker('sewer'));
    raise exception 'Sewing started without cut pieces';
  exception when check_violation then null;
  end;
  if (select items->0->>'stage' from public.get_packing_queue() where external_order_id = 'prd-y') <> 'queue'
    or (select items->0->>'stage' from public.get_packing_queue() where external_order_id = 'prd-x') <> 'sewing' then
    raise exception 'Packing queue does not report the production stage';
  end if;
end;
$$;

-- Y batal: 1 pcs yang dijahit untuk Y beralih ke Z, antrian potong menjadi 2.
reset role;
update public.orders set source_status = 'CANCELLED' where external_order_id = 'prd-y';
set local role authenticated;

do $$
begin
  if (select to_cut from public.get_production_board() where sku = 'PRD-A') <> 2 then
    raise exception 'Cancelled order is still queued for cutting';
  end if;

  perform public.record_production('PRD-A', 'finish_sewing', 2, pg_temp.worker('sewer'));
  perform public.record_production('PRD-A', 'finish', 2, pg_temp.worker('sewer'));
  if (select row(rak, finishing, sewing) from public.get_production_board() where sku = 'PRD-A') <> row(3, 0, 0) then
    raise exception 'Finishing does not move goods to the shelf';
  end if;
  if not exists (
    select 1 from public.get_stock_movements('PRD-A') m where m.kind = 'finish' and m.quantity_delta = 2
  ) then
    raise exception 'Finished goods are not recorded in the stock history';
  end if;
  -- Rak 3: X (2) siap, Z mendapat 1 dari rak dan 2 antrian potong.
  if (select short_quantity from public.get_packing_queue() where external_order_id = 'prd-x') <> 0 then
    raise exception 'Order covered by the shelf is not ready to pack';
  end if;

  -- Potongan tanpa pesanan muncul sebagai surplus.
  perform public.record_production('PRD-A', 'cut', 5, pg_temp.worker('cutter'));
  if (select row(to_cut, surplus_cut) from public.get_production_board() where sku = 'PRD-A') <> row(0, 3) then
    raise exception 'Surplus cut pieces are not reported';
  end if;
end;
$$;

rollback;
