begin;

insert into auth.users (id, email) values
  ('d8000000-0000-4000-8000-000000000001', 'prio-admin@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000002', 'prio-owner@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000003', 'prio-seller-a@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000004', 'prio-seller-b@fixture.invalid');
update public.profiles set role = 'warehouse_admin', display_name = 'Admin Uji' where id = 'd8000000-0000-4000-8000-000000000001';
update public.profiles set role = 'owner' where id = 'd8000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller'
  where id in ('d8000000-0000-4000-8000-000000000003', 'd8000000-0000-4000-8000-000000000004');
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d8000000-0000-4000-8000-0000000000a1', 'shopee', 'prio-a', 'Toko A'),
  ('d8000000-0000-4000-8000-0000000000a2', 'shopee', 'prio-b', 'Toko B');
insert into public.store_sellers (store_id, seller_id) values
  ('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-000000000003'),
  ('d8000000-0000-4000-8000-0000000000a2', 'd8000000-0000-4000-8000-000000000004');
insert into public.master_products (sku, display_name, process_in_warehouse, supplied_by_seller) values
  ('PRI-3IN1', 'Setelan 3 in 1', true, false), ('PRI-JAS', 'Jas', true, false), ('PRI-ROMPI', 'Rompi', true, false),
  ('PRI-CELANA', 'Celana', true, false), ('PRI-KEMEJA', 'Kemeja', true, false), ('PRI-BATIK', 'Batik', false, true);
set local role authenticated;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000002';
select public.set_product_components('PRI-3IN1',
  '[{"sku":"PRI-JAS","quantity":1},{"sku":"PRI-ROMPI","quantity":1},{"sku":"PRI-CELANA","quantity":1}]');
reset role;

-- siap: jas lengkap. set: 3 in 1 tanpa celana. mix: jas dan kemeja yang belum ada. jas: pesanan baru. batik: menunggu seller.
insert into public.orders (id, store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items)
select ('d8000000-0000-4000-8000-0000000000' || v.id)::uuid, ('d8000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'prio-' || v.name, now() - v.age * interval '1 hour', now() + v.due * interval '1 hour', 'READY_TO_SHIP', now(), v.items::jsonb
from (values
  ('b1', 'a1', 'siap', 9, 9, '[{"sku":"PRI-JAS","product":"Jas","quantity":1}]'),
  ('b2', 'a1', 'set', 8, 30, '[{"sku":"PRI-3IN1","product":"Setelan","quantity":1}]'),
  ('b3', 'a1', 'mix', 7, 5, '[{"sku":"PRI-JAS","product":"Jas","quantity":1},{"sku":"PRI-KEMEJA","product":"Kemeja","quantity":1}]'),
  ('b4', 'a2', 'jas', 6, 4, '[{"sku":"PRI-JAS","product":"Jas","quantity":1}]'),
  ('b5', 'a2', 'batik', 5, 4, '[{"sku":"PRI-JAS","product":"Jas","quantity":1},{"sku":"PRI-BATIK","product":"Batik","quantity":1}]')
) as v(id, store, name, age, due, items);

create temp table before_state (order_id uuid, sku text, from_rak integer, to_cut integer);
create function pg_temp.rak(p_name text, p_sku text) returns integer language sql security definer as $$
  select a.from_rak from wms_private.pipeline_allocation() a join public.orders o on o.id = a.order_id
  where o.external_order_id = 'prio-' || p_name and a.sku = p_sku;
$$;
create function pg_temp.changed() returns boolean language sql security definer as $$
  select exists (
    (select order_id, sku, from_rak, to_cut from wms_private.pipeline_allocation() except table before_state)
    union all
    (table before_state except select order_id, sku, from_rak, to_cut from wms_private.pipeline_allocation())
  );
$$;
grant execute on function pg_temp.rak(text, text), pg_temp.changed() to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000001';
select public.record_stock_movement('PRI-JAS', 'receipt', 3, null), public.record_stock_movement('PRI-ROMPI', 'receipt', 1, null);
reset role;
insert into before_state select order_id, sku, from_rak, to_cut from wms_private.pipeline_allocation();
set local role authenticated;

do $$
declare
  v_jas uuid := 'd8000000-0000-4000-8000-0000000000b4';
  v_preview jsonb;
begin
  if pg_temp.rak('set', 'PRI-JAS') <> 1 or pg_temp.rak('mix', 'PRI-JAS') <> 1 or pg_temp.rak('jas', 'PRI-JAS') <> 0 then
    raise exception 'Fixture allocation is wrong';
  end if;
  v_preview := public.get_priority_preview(v_jas);
  if v_preview->>'blocker' is not null or jsonb_array_length(v_preview->'sources') <> 1
    or v_preview->'sources'->0->>'externalOrderId' <> 'prio-set'
    or v_preview->'sources'->0->'missing'->0->>'product' <> 'Celana'
    or (v_preview->'sources'->0->>'sameStore')::boolean then
    raise exception 'Preview is wrong: %', v_preview;
  end if;
  if public.get_priority_preview('d8000000-0000-4000-8000-0000000000b1')->>'blocker' <> 'ready'
    or public.get_priority_preview('d8000000-0000-4000-8000-0000000000b2')->>'blocker' <> 'no_stock'
    or public.get_priority_preview('d8000000-0000-4000-8000-0000000000b5')->>'blocker' <> 'seller_goods' then
    raise exception 'Blockers are wrong';
  end if;
  begin
    perform public.prioritize_order(v_jas, '  ');
    raise exception 'An empty reason was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.prioritize_order('d8000000-0000-4000-8000-0000000000b2', 'Batas kirim hari ini');
    raise exception 'An order that stays incomplete was prioritized';
  exception when check_violation then null;
  end;

  perform public.prioritize_order(v_jas, 'Batas kirim hari ini');
  -- Pesanan yang sudah siap dan pesanan lain tidak ikut tergeser.
  if pg_temp.rak('jas', 'PRI-JAS') <> 1 or pg_temp.rak('set', 'PRI-JAS') <> 0 or pg_temp.rak('set', 'PRI-ROMPI') <> 1
    or pg_temp.rak('siap', 'PRI-JAS') <> 1 or pg_temp.rak('mix', 'PRI-JAS') <> 1 or pg_temp.rak('batik', 'PRI-JAS') <> 0 then
    raise exception 'Stock moved from the wrong order';
  end if;
  if (select to_cut from public.get_production_board() where sku = 'PRI-JAS') <> 2 then
    raise exception 'Total production changed';
  end if;
  if (select priorities->0->>'direction' from public.get_packing_queue() where external_order_id = 'prio-jas') <> 'taken'
    or (select priorities->0->'orders'->0->>'externalOrderId' from public.get_packing_queue() where external_order_id = 'prio-set') <> 'prio-jas' then
    raise exception 'Priority notes are missing';
  end if;

  perform public.cancel_order_priority(v_jas);
  if pg_temp.changed() then raise exception 'Cancelling did not restore the queue'; end if;
  if (select priorities->0->>'cancelledAt' from public.get_packing_queue() where external_order_id = 'prio-jas') is null then
    raise exception 'Cancelled priority lost its history';
  end if;
  begin
    perform public.cancel_order_priority(v_jas);
    raise exception 'A priority was cancelled twice';
  exception when no_data_found then null;
  end;
  perform public.prioritize_order(v_jas, 'Batas kirim hari ini');
end;
$$;

-- Pesanan yang didahulukan lalu batal mengembalikan giliran ke pesanan lama.
reset role;
update public.orders set source_status = 'CANCELLED' where external_order_id = 'prio-jas';
do $$
begin
  if pg_temp.rak('set', 'PRI-JAS') <> 1 or exists (select 1 from public.order_stock_slots) then
    raise exception 'A cancelled order kept its turn';
  end if;
end;
$$;
update public.orders set source_status = 'PROCESSED', packages = jsonb_build_array(jsonb_build_object('id', external_order_id))
  where external_order_id in ('prio-jas', 'prio-set', 'prio-siap');
do $$ begin if pg_temp.changed() then raise exception 'Queue did not return to its order'; end if; end; $$;

set local role authenticated;
do $$
begin
  perform public.prioritize_order('d8000000-0000-4000-8000-0000000000b4', 'Batas kirim hari ini');
  begin
    perform public.pack_order('d8000000-0000-4000-8000-0000000000b2');
    raise exception 'The delayed order was packed';
  exception when check_violation then null;
  end;
end;
$$;

-- Seller pesanan lama melihat alasan tanpa data toko lain. Seller lain tidak melihat apa pun.
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000003';
do $$
begin
  if (select array_agg(order_id || ':' || reason) from public.get_seller_priority_notes())
      is distinct from array['d8000000-0000-4000-8000-0000000000b2:Batas kirim hari ini'] then
    raise exception 'Seller cannot see why the order is delayed';
  end if;
  if public.get_priority_preview('d8000000-0000-4000-8000-0000000000b4') is not null
    or public.get_order_priorities('d8000000-0000-4000-8000-0000000000b2') is not null then
    raise exception 'Seller can read warehouse priorities';
  end if;
  begin
    perform public.prioritize_order('d8000000-0000-4000-8000-0000000000b2', 'Milik saya');
    raise exception 'Seller can prioritize an order';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.cancel_order_priority('d8000000-0000-4000-8000-0000000000b4');
    raise exception 'Seller can cancel a priority';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.order_priorities;
    raise exception 'Priorities are readable directly';
  exception when insufficient_privilege then null;
  end;
end;
$$;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000004';
do $$
begin
  if exists (select 1 from public.get_seller_priority_notes()) then raise exception 'Another seller sees the note'; end if;
end;
$$;

-- Setelah dipacking giliran tetap tertukar, dan pesanan lama dapat didahulukan kembali.
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000001';
do $$
begin
  perform public.mark_label_printed('d8000000-0000-4000-8000-0000000000b4', 'prio-jas');
  perform public.mark_label_printed('d8000000-0000-4000-8000-0000000000b2', 'prio-set');
  perform public.mark_label_printed('d8000000-0000-4000-8000-0000000000b1', 'prio-siap');
  perform public.pack_order('d8000000-0000-4000-8000-0000000000b4');
  if pg_temp.rak('siap', 'PRI-JAS') <> 1 or pg_temp.rak('mix', 'PRI-JAS') <> 1 or pg_temp.rak('set', 'PRI-JAS') <> 0 then
    raise exception 'Packing the prioritized order moved other orders';
  end if;
  begin
    perform public.cancel_order_priority('d8000000-0000-4000-8000-0000000000b4');
    raise exception 'A packed priority was cancelled';
  exception when unique_violation then null;
  end;
  perform public.unpack_order('d8000000-0000-4000-8000-0000000000b4');
  if pg_temp.rak('jas', 'PRI-JAS') <> 1 or pg_temp.rak('set', 'PRI-JAS') <> 0 then
    raise exception 'Unpacking lost the priority';
  end if;
  perform public.pack_order('d8000000-0000-4000-8000-0000000000b4');

  perform public.record_stock_movement('PRI-CELANA', 'receipt', 1, null);
  perform public.prioritize_order('d8000000-0000-4000-8000-0000000000b2', 'Sudah terlambat satu hari');
  if pg_temp.rak('set', 'PRI-JAS') <> 1 or pg_temp.rak('mix', 'PRI-JAS') <> 0 or pg_temp.rak('siap', 'PRI-JAS') <> 1 then
    raise exception 'The delayed order cannot be prioritized again';
  end if;
  perform public.pack_order('d8000000-0000-4000-8000-0000000000b2');
  perform public.pack_order('d8000000-0000-4000-8000-0000000000b1');
  perform public.record_stock_movement('PRI-JAS', 'receipt', 1, null);
  if pg_temp.rak('mix', 'PRI-JAS') <> 1 or pg_temp.rak('batik', 'PRI-JAS') <> 0 then
    raise exception 'A yielding order fell behind newer orders';
  end if;
end;
$$;

rollback;
