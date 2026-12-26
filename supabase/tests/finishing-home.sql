begin;

insert into auth.users (id, email) values
  ('e0000000-0000-4000-8000-000000000002', 'fin-hanca@fixture.invalid'),
  ('e0000000-0000-4000-8000-000000000003', 'fin-finishing@fixture.invalid'),
  ('e0000000-0000-4000-8000-000000000004', 'fin-guest@fixture.invalid');
update public.profiles set role = 'pic_hanca' where id = 'e0000000-0000-4000-8000-000000000002';
update public.profiles set role = 'pic_finishing', display_name = 'Tes Periksa' where id = 'e0000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('e0000000-0000-4000-8000-0000000000a1', 'shopee', 'fin-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('FIN-JAS', 'Jas', true);
insert into public.team_members (id, name, job, created_by) values
  ('e0000000-0000-4000-8000-0000000000c1', 'Tes Potong', 'cutter', 'e0000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-0000000000c2', 'Tes Jahit', 'sewer', 'e0000000-0000-4000-8000-000000000002');
insert into public.orders (store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items)
select 'e0000000-0000-4000-8000-0000000000a1', v.name, now() - v.age * interval '1 hour', now() + v.due * interval '1 hour', v.status, now(),
  '[{"sku":"FIN-JAS","product":"Jas","quantity":2}]'
from (values
  ('fin-late', 9, -3, 'READY_TO_SHIP'), ('fin-later', 8, 60, 'READY_TO_SHIP'), ('fin-soon', 7, 20, 'READY_TO_SHIP'),
  ('fin-cancelled', 6, 1, 'CANCELLED')
) v(name, age, due, status);
-- Pemeriksaan kemarin tidak ikut hitungan hari ini.
insert into public.production_movements (sku, from_stage, to_stage, quantity, recorded_by, recorded_at)
values ('FIN-JAS', 'finishing', null, 9, 'e0000000-0000-4000-8000-000000000003',
  date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta' - interval '1 minute');

create temp table before_counts as
  select coalesce(sum(quantity) filter (where stage = 'finishing'), 0)::integer as waiting,
    coalesce(sum(rework) filter (where stage = 'sewing'), 0)::integer as reworking from public.sewer_levels;
grant select on before_counts to authenticated;
create function pg_temp.listed() returns text language sql as $$
  select string_agg(concat_ws(':', external_order_id, quantity, sewers), ',') from public.get_finishing_deadlines() where sku = 'FIN-JAS';
$$;

set local role authenticated;
do $$
declare
  v_counts record;
  v_text text;
begin
  perform set_config('request.jwt.claim.sub', 'e0000000-0000-4000-8000-000000000002', true);
  perform public.record_production('FIN-JAS', 'cut', 6, 'e0000000-0000-4000-8000-0000000000c1');
  perform public.record_production('FIN-JAS', 'start_sewing', 6, 'e0000000-0000-4000-8000-0000000000c2');
  perform public.record_production('FIN-JAS', 'finish_sewing', 5, 'e0000000-0000-4000-8000-0000000000c2');
  if exists (select 1 from public.get_finishing_deadlines()) or exists (select 1 from public.get_finishing_history())
    or exists (select 1 from public.get_finishing_counts()) then
    raise exception 'PIC Hanca can read finishing data';
  end if;

  perform set_config('request.jwt.claim.sub', 'e0000000-0000-4000-8000-000000000003', true);
  -- Barang di finishing menutup pesanan terlama dulu. Pesanan yang masih longgar tidak ditampilkan.
  if pg_temp.listed() is distinct from 'fin-late:2:Tes Jahit 5 pcs,fin-soon:1:Tes Jahit 5 pcs' then
    raise exception 'Finishing deadlines are wrong: %', pg_temp.listed();
  end if;
  if exists (select 1 from public.get_sewer_levels() where sku = 'FIN-JAS' and stage = 'sewing') then
    raise exception 'Normal sewing is visible to PIC Finishing';
  end if;

  perform public.record_production('FIN-JAS', 'rework', 1, 'e0000000-0000-4000-8000-0000000000c2', 'Kancing lepas');
  perform public.record_production('FIN-JAS', 'finish', 2, 'e0000000-0000-4000-8000-0000000000c2');
  select c.waiting - b.waiting as waiting, c.reworking - b.reworking as reworking, c.passed_today, c.returned_today into v_counts
  from public.get_finishing_counts() c, before_counts b;
  if v_counts.waiting <> 2 or v_counts.reworking <> 1 or v_counts.passed_today < 2 or v_counts.passed_today >= 9 or v_counts.returned_today < 1 then
    raise exception 'Finishing counts are wrong: %', v_counts;
  end if;
  if (select rework || ':' || rework_note from public.get_sewer_levels() where sku = 'FIN-JAS' and stage = 'sewing') is distinct from '1:Kancing lepas' then
    raise exception 'Reworked goods are not visible';
  end if;
  select string_agg(concat_ws(':', quantity, passed, note, sewer_name, recorded_by_name), ',' order by quantity) into v_text
  from public.get_finishing_history() where sku = 'FIN-JAS';
  if v_text is distinct from '1:f:Kancing lepas:Tes Jahit:Tes Periksa,2:t:Tes Jahit:Tes Periksa,9:t:Tes Periksa' then
    raise exception 'Finishing history is wrong: %', v_text;
  end if;

  perform set_config('request.jwt.claim.sub', 'e0000000-0000-4000-8000-000000000004', true);
  if exists (select 1 from public.get_finishing_deadlines()) or exists (select 1 from public.get_finishing_history())
    or exists (select 1 from public.get_finishing_counts()) or exists (select 1 from public.get_sewer_levels()) then
    raise exception 'Guest can read finishing data';
  end if;
end;
$$;

rollback;
