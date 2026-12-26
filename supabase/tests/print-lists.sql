begin;

create function pg_temp.worker(p_job text) returns uuid language sql security definer as $$
  insert into public.team_members (name, job, created_by) values ('Tes ' || p_job, p_job, (select auth.uid()))
  on conflict (job, lower(name)) do update set active = true returning id;
$$;

insert into auth.users (id, email) values
  ('d9000000-0000-4000-8000-000000000001', 'print-admin@fixture.invalid'),
  ('d9000000-0000-4000-8000-000000000003', 'print-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd9000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'd9000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d9000000-0000-4000-8000-0000000000a1', 'shopee', 'print-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('PRN-JAS', 'Jas', true), ('PRN-CELANA', 'Celana', true);
insert into public.orders (store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items, packages)
select 'd9000000-0000-4000-8000-0000000000a1', 'prn-' || v.name, now() - v.age * interval '1 hour', now() + v.due * interval '1 day',
  'READY_TO_SHIP', now(), v.items::jsonb, v.packages::jsonb
from (values
  ('late', 5, 3, '[{"sku":"PRN-JAS","product":"Jas","quantity":2}]', '[{"id":"P1","trackingNumber":"RESI1"}]'),
  ('soon', 4, 1, '[{"sku":"PRN-JAS","product":"Jas","quantity":1}]', '[]'),
  ('cut-1', 3, 2, '[{"sku":"PRN-CELANA","product":"Celana","quantity":2},{"sku":"PRN-JAS","product":"Jas","quantity":1}]', '[]'),
  ('cut-2', 2, 1, '[{"sku":"PRN-CELANA","product":"Celana","quantity":3}]', '[]')
) as v(name, age, due, items, packages);

set local role authenticated;
set local request.jwt.claim.sub = 'd9000000-0000-4000-8000-000000000001';
do $$
declare
  v_row record;
begin
  perform public.record_stock_movement('PRN-JAS', 'receipt', 3, null);
  if (select array_agg(external_order_id order by n) from (
      select external_order_id, row_number() over () as n from public.get_picking_list() where external_order_id like 'prn-%'
    ) p) is distinct from array['prn-soon', 'prn-late'] then
    raise exception 'Picking list has the wrong orders';
  end if;
  select * into v_row from public.get_picking_list() where external_order_id = 'prn-late';
  if v_row.tracking_numbers <> array['RESI1'] or v_row.items <> '[{"sku":"PRN-JAS","product":"Jas","quantity":2}]' then
    raise exception 'Picking details are wrong';
  end if;

  select * into v_row from public.get_cutting_list() where sku = 'PRN-CELANA';
  if v_row.to_cut <> 5 or v_row.orders->0->>'externalOrderId' <> 'prn-cut-2' or jsonb_array_length(v_row.orders) <> 2 then
    raise exception 'Cutting batch is wrong';
  end if;
  perform public.record_production('PRN-CELANA', 'cut', 4, pg_temp.worker('cutter'));
  if (select to_cut from public.get_cutting_list() where sku = 'PRN-CELANA') <> 1
    or exists (select 1 from public.get_cutting_list() c join public.get_production_board() b using (sku) where c.to_cut <> b.to_cut) then
    raise exception 'Recorded cuts stay on the cutting list';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'd9000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_picking_list()) or exists (select 1 from public.get_cutting_list()) then
    raise exception 'Seller can read warehouse lists';
  end if;
end;
$$;

rollback;
