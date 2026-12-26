begin;

insert into auth.users (id, email) values
  ('de000000-0000-4000-8000-000000000002', 'home-hanca@fixture.invalid'),
  ('de000000-0000-4000-8000-000000000003', 'home-finishing@fixture.invalid');
update public.profiles set role = 'pic_hanca' where id = 'de000000-0000-4000-8000-000000000002';
update public.profiles set role = 'pic_finishing' where id = 'de000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('de000000-0000-4000-8000-0000000000a1', 'shopee', 'home-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('HOME-JAS', 'Jas', true);
insert into public.team_members (id, name, job, created_by) values
  ('de000000-0000-4000-8000-0000000000c1', 'Tes Potong', 'cutter', 'de000000-0000-4000-8000-000000000002'),
  ('de000000-0000-4000-8000-0000000000c2', 'Tes Jahit', 'sewer', 'de000000-0000-4000-8000-000000000002');
insert into public.orders (store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items)
select 'de000000-0000-4000-8000-0000000000a1', v.name, now() - v.age * interval '1 hour', now() + v.due * interval '1 hour', v.status, now(),
  '[{"sku":"HOME-JAS","product":"Jas","quantity":2}]'
from (values
  ('home-sewn', 9, 40, 'READY_TO_SHIP'), ('home-late', 8, -3, 'READY_TO_SHIP'), ('home-soon', 7, 47, 'READY_TO_SHIP'),
  ('home-later', 6, 49, 'READY_TO_SHIP'), ('home-none', 5, null, 'READY_TO_SHIP'), ('home-cancelled', 4, 1, 'CANCELLED')
) v(name, age, due, status);

update public.orders set cancel_by = now() + interval '20 hours' where external_order_id = 'home-late';

create function pg_temp.listed() returns text language sql as $$
  select string_agg(concat_ws(':', external_order_id, stage, quantity, sewers), ',') from public.get_hanca_deadlines() where sku = 'HOME-JAS';
$$;

set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub', 'de000000-0000-4000-8000-000000000002', true);
  -- Tiga jahitan menutup pesanan terlama dan separuh pesanan berikutnya. Satu potongan menutup sisanya.
  perform public.record_production('HOME-JAS', 'cut', 4, 'de000000-0000-4000-8000-0000000000c1');
  perform public.record_production('HOME-JAS', 'start_sewing', 3, 'de000000-0000-4000-8000-0000000000c2');
  if pg_temp.listed() is distinct from
    'home-late:sew:1,home-late:sewing:1:Tes Jahit 3 pcs,home-sewn:sewing:2:Tes Jahit 3 pcs,home-soon:cut:2' then
    raise exception 'Deadlines are wrong: %', pg_temp.listed();
  end if;
  if (select count(*) filter (where cancel_by is not null) from public.get_hanca_deadlines()
      where external_order_id in ('home-late', 'home-sewn')) <> 2
    or exists (select 1 from public.get_hanca_deadlines() where external_order_id <> 'home-late' and cancel_by is not null) then
    raise exception 'Automatic cancellation time is wrong';
  end if;
  -- Barang yang sudah disetor bukan lagi tugas PIC Hanca, tetapi tetap terlihat menunggu diperiksa.
  perform public.record_production('HOME-JAS', 'finish_sewing', 2, 'de000000-0000-4000-8000-0000000000c2');
  if pg_temp.listed() is distinct from 'home-late:sew:1,home-late:sewing:1:Tes Jahit 1 pcs,home-soon:cut:2'
    or (select quantity from public.get_sewer_levels() where sku = 'HOME-JAS' and stage = 'finishing') <> 2 then
    raise exception 'Submitted goods are wrong: %', pg_temp.listed();
  end if;

  perform set_config('request.jwt.claim.sub', 'de000000-0000-4000-8000-000000000003', true);
  if exists (select 1 from public.get_hanca_deadlines()) or exists (select 1 from public.get_sewer_levels() where stage = 'sewing') then
    raise exception 'PIC Finishing can read sewing data';
  end if;
end;
$$;

rollback;
