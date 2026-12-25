begin;

insert into auth.users (id, email) values
  ('d7000000-0000-4000-8000-000000000001', 'ready-admin@fixture.invalid'),
  ('d7000000-0000-4000-8000-000000000002', 'ready-owner@fixture.invalid'),
  ('d7000000-0000-4000-8000-000000000003', 'ready-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd7000000-0000-4000-8000-000000000001';
update public.profiles set role = 'owner' where id = 'd7000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id = 'd7000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d7000000-0000-4000-8000-0000000000a1', 'tiktok', 'ready-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse, supplied_by_seller) values
  ('RDY-3IN1', 'Setelan 3 in 1', true, false), ('RDY-JAS', 'Jas', true, false), ('RDY-ROMPI', 'Rompi', true, false),
  ('RDY-CELANA', 'Celana', true, false), ('RDY-KEMEJA', 'Kemeja', true, false), ('RDY-BATIK', 'Batik', false, true);

set local role authenticated;
set local request.jwt.claim.sub = 'd7000000-0000-4000-8000-000000000002';
select public.set_product_components('RDY-3IN1',
  '[{"sku":"RDY-JAS","quantity":1},{"sku":"RDY-ROMPI","quantity":1},{"sku":"RDY-CELANA","quantity":1}]');
reset role;

-- set: 3 in 1 terlama. jas: hanya jas. p1 dan p2 satu paket. batik: kemeja dan barang seller.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
select ('d7000000-0000-4000-8000-0000000000' || v.id)::uuid, 'd7000000-0000-4000-8000-0000000000a1',
  'rdy-' || v.name, now() - v.age * interval '1 hour', 'AWAITING_COLLECTION', now(), v.items::jsonb, v.packages::jsonb
from (values
  ('b1', 'set', 5, '[{"sku":"RDY-3IN1","product":"Setelan","quantity":1}]', '[{"id":"SET"}]'),
  ('b2', 'jas', 4, '[{"sku":"RDY-JAS","product":"Jas","quantity":1}]', '[]'),
  ('b3', 'p1', 3, '[{"sku":"RDY-KEMEJA","product":"Kemeja","quantity":1}]', '[{"id":"PKG"}]'),
  ('b4', 'p2', 2, '[{"sku":"RDY-CELANA","product":"Celana","quantity":1}]', '[{"id":"PKG"}]'),
  ('b5', 'batik', 1, '[{"sku":"RDY-KEMEJA","product":"Kemeja","quantity":1},{"sku":"RDY-BATIK","product":"Batik","quantity":1}]', '[{"id":"BATIK"}]')
) as v(id, name, age, items, packages);

set local role authenticated;
set local request.jwt.claim.sub = 'd7000000-0000-4000-8000-000000000001';
do $$
declare
  v_key text;
begin
  perform public.mark_label_printed('d7000000-0000-4000-8000-0000000000b1', 'SET');
  perform public.mark_label_printed('d7000000-0000-4000-8000-0000000000b3', 'PKG');
  perform public.mark_label_printed('d7000000-0000-4000-8000-0000000000b5', 'BATIK');
  perform public.record_stock_movement('RDY-JAS', 'receipt', 1, null);
  perform public.record_stock_movement('RDY-ROMPI', 'receipt', 1, null);
  perform public.record_stock_movement('RDY-KEMEJA', 'receipt', 2, null);

  -- Jas dan rompi tetap milik pesanan 3 in 1 yang lebih lama walau celananya belum ada.
  if exists (select 1 from public.get_packing_queue(0, 'ready') where external_order_id like 'rdy-%') then
    raise exception 'An incomplete order is listed as ready';
  end if;
  if (select array_agg(external_order_id order by ordered_at) from public.get_packing_queue(0, 'not_ready') where external_order_id like 'rdy-%')
      is distinct from array['rdy-set', 'rdy-jas', 'rdy-p1', 'rdy-p2', 'rdy-batik'] then
    raise exception 'Unfinished orders are missing';
  end if;
  if (select short_quantity from public.get_packing_queue() where external_order_id = 'rdy-set') <> 1
    or (select short_quantity from public.get_packing_queue() where external_order_id = 'rdy-jas') <> 1
    or (select to_cut from public.get_production_board() where sku = 'RDY-JAS') <> 1
    or (select to_cut from public.get_production_board() where sku = 'RDY-CELANA') <> 2 then
    raise exception 'Older order lost its reserved stock';
  end if;
  begin
    perform public.pack_order('d7000000-0000-4000-8000-0000000000b2');
    raise exception 'A newer order took reserved stock';
  exception when check_violation then null;
  end;

  -- Satu celana melengkapi 3 in 1. Pasangan paket tetap menunggu celana kedua.
  perform public.record_stock_movement('RDY-CELANA', 'receipt', 1, null);
  select i->>'key' into v_key from public.get_packing_queue() q, jsonb_array_elements(q.seller_items) i
    where q.external_order_id = 'rdy-batik';
  perform public.set_seller_item_received('d7000000-0000-4000-8000-0000000000b5', v_key, true);
  if (select array_agg(external_order_id order by ordered_at) from public.get_packing_queue(0, 'ready') where external_order_id like 'rdy-%')
      is distinct from array['rdy-set', 'rdy-batik'] then
    raise exception 'Ready orders are wrong';
  end if;
  perform public.record_stock_movement('RDY-CELANA', 'receipt', 1, null);
  if (select count(*) from public.get_packing_queue(0, 'ready') where external_order_id in ('rdy-p1', 'rdy-p2')) <> 2 then
    raise exception 'A complete combined package is not ready';
  end if;
  if (select (c.ready, c.not_ready) from public.get_packing_counts() c)
      is distinct from (select (count(*) filter (where ready)::integer, count(*) filter (where not ready)::integer) from public.get_packing_queue()) then
    raise exception 'Counts do not match the queue';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'd7000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_packing_queue(0, 'ready')) or exists (select 1 from public.get_packing_counts() where ready + not_ready > 0) then
    raise exception 'Seller can read the packing queue';
  end if;
end;
$$;

rollback;
