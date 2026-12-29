begin;

insert into auth.users (id, email) values
  ('c4000000-0000-4000-8000-000000000001', 'dash-admin@fixture.invalid'),
  ('c4000000-0000-4000-8000-000000000002', 'dash-owner@fixture.invalid'),
  ('c4000000-0000-4000-8000-000000000003', 'dash-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'c4000000-0000-4000-8000-000000000001';
update public.profiles set role = 'owner' where id = 'c4000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id = 'c4000000-0000-4000-8000-000000000003';

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('c4000000-0000-4000-8000-0000000000a1', 'shopee', 'dash-shopee', 'Dasbor Shopee'),
  ('c4000000-0000-4000-8000-0000000000a2', 'tiktok', 'dash-tiktok', 'Dasbor TikTok');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('DASH-A', 'Kemeja dasbor', true), ('DASH-B', 'Nonaktif', false), ('DASH-C', 'Siap', true);

insert into public.stock_levels (sku, on_hand) values ('DASH-C', 2);

-- Saldo lama SKU nonaktif tidak masuk ringkasan produksi gudang.
insert into public.production_levels (sku, stage, quantity) values ('DASH-B', 'finishing', 7);
-- Angka dibandingkan sebelum dan sesudah agar data yang sudah ada tidak memengaruhi tes.
create temporary table snapshots (moment text, body jsonb) on commit drop;
grant select, insert on snapshots to authenticated;
set local role authenticated;
set local request.jwt.claim.sub = 'c4000000-0000-4000-8000-000000000001';
insert into snapshots values ('before', public.get_dashboard_summary());
reset role;

insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items, ship_by, buyer_message, packages)
select v.store_id::uuid, v.external_order_id, v.ordered_at, v.status, now(), v.items::jsonb, v.ship_by, v.message, v.packages::jsonb
from (values
  -- Pesanan tanpa SKU gudang tidak masuk tahap, perhatian, maupun grafik.
  ('c4000000-0000-4000-8000-0000000000a1', 'dash-hidden', now(), 'READY_TO_SHIP',
    '[{"sku":"DASH-B","product":"B","quantity":1},{"sku":"DASH-X","product":"X","quantity":1}]',
    now() - interval '1 hour', 'Pesan', '[]'),
  -- Lewat batas, ada pesan, belum diproses.
  ('c4000000-0000-4000-8000-0000000000a1', 'dash-late', now(), 'READY_TO_SHIP', '[{"sku":"DASH-A","product":"A","quantity":3},{"sku":"DASH-X","product":"X","quantity":1}]', now() - interval '1 hour', 'Tolong cepat', '[{"id":"D0"}]'),
  -- Label belum dicetak pada salah satu paket.
  ('c4000000-0000-4000-8000-0000000000a2', 'dash-unprinted', now(), 'AWAITING_COLLECTION', '[{"sku":"DASH-C","product":"A","quantity":1}]', now() + interval '3 days', null, '[{"id":"D1"},{"id":"D2"}]'),
  -- Sudah dicetak, batas kirim pada akhir hari ini WIB.
  ('c4000000-0000-4000-8000-0000000000a1', 'dash-printed', now(), 'PROCESSED', '[{"sku":"DASH-C","product":"A","quantity":1}]',
    (((now() at time zone 'Asia/Jakarta')::date + 1)::timestamp at time zone 'Asia/Jakarta') - interval '1 microsecond', null, '[{"id":"D3"}]'),
  -- Sudah dikirim dan batal tidak perlu perhatian. Pesanan batal tidak masuk grafik.
  ('c4000000-0000-4000-8000-0000000000a1', 'dash-shipped', now() - interval '6 days', 'SHIPPED', '[{"sku":"DASH-A","product":"A","quantity":1}]', now() - interval '1 day', 'Halo', '[{"id":"D4"}]'),
  ('c4000000-0000-4000-8000-0000000000a1', 'dash-cancelled', now(), 'CANCELLED', '[{"sku":"DASH-A","product":"A","quantity":1}]', now() - interval '1 day', 'Batal', '[{"id":"D5"}]'),
  ('c4000000-0000-4000-8000-0000000000a1', 'dash-old', now() - interval '8 days', 'COMPLETED', '[{"sku":"DASH-A","product":"A","quantity":1}]', null, null, '[]')
) as v(store_id, external_order_id, ordered_at, status, items, ship_by, message, packages);
insert into public.label_prints (order_id, package_id, printed_by)
select o.id, p.package_id, 'c4000000-0000-4000-8000-000000000001'
from (values ('dash-unprinted', 'D1'), ('dash-printed', 'D3')) as p(external_order_id, package_id)
join public.orders o using (external_order_id);

set local role authenticated;
insert into snapshots values ('after', public.get_dashboard_summary());

do $$
declare
  v_before jsonb := (select body from snapshots where moment = 'before');
  v_after jsonb := (select body from snapshots where moment = 'after');
  v_path text;
  v_expected integer;
  v_kind text;
  v_orders text[];
begin
  for v_path, v_expected in select * from (values
    ('{stages,ready}', 1), ('{stages,arranged}', 2), ('{stages,packed}', 0),
    ('{attention,overdue}', 1), ('{attention,today}', 1), ('{attention,unprinted}', 1), ('{attention,message}', 1),
    ('{production,cut}', 3), ('{shortageTotal}', 1),
    ('{daily,6,shopee}', 2), ('{daily,6,tiktok}', 1), ('{daily,0,shopee}', 1)
  ) as e(path, expected) loop
    if (v_after #>> v_path::text[])::integer - (v_before #>> v_path::text[])::integer is distinct from v_expected then
      raise exception 'Dashboard % is wrong: % to %', v_path, v_before #> v_path::text[], v_after #> v_path::text[];
    end if;
  end loop;
  if jsonb_array_length(v_after->'daily') <> 7 or v_after->'stores' <> 'null'::jsonb then
    raise exception 'Dashboard days or store access is wrong';
  end if;

  if (v_after->'production'->>'finishing')::integer <> 0 then
    raise exception 'SKU nonaktif masuk ringkasan produksi';
  end if;
  -- Setiap angka sama dengan daftar yang dibukanya.
  for v_kind, v_orders in select * from (values
    ('overdue', array['dash-late']), ('today', array['dash-printed']),
    ('unprinted', array['dash-unprinted']), ('message', array['dash-late'])
  ) as e(kind, orders) loop
    if (select array_agg(external_order_id) from public.get_order_list('to_ship', p_warehouse_only => true, p_attention => v_kind)
        where external_order_id like 'dash-%') is distinct from v_orders then
      raise exception 'Attention list % is wrong', v_kind;
    end if;
    if (select coalesce(sum(total), 0) from public.get_order_group_counts(p_warehouse_only => true, p_attention => v_kind))
        <> (v_after->'attention'->>v_kind)::integer then
      raise exception 'Attention count % differs from the dashboard', v_kind;
    end if;
  end loop;
end;
$$;

set local request.jwt.claim.sub = 'c4000000-0000-4000-8000-000000000002';
do $$
begin
  if jsonb_array_length(public.get_dashboard_summary()->'stores') <> 2 then
    raise exception 'Owner cannot see store connections';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'c4000000-0000-4000-8000-000000000003';
do $$
begin
  if public.get_dashboard_summary() is not null then
    raise exception 'Seller can read the warehouse dashboard';
  end if;
end;
$$;

rollback;
