begin;

insert into auth.users (id, email) values
  ('d9000000-0000-4000-8000-000000000001', 'pkg-admin@fixture.invalid'),
  ('d9000000-0000-4000-8000-000000000002', 'pkg-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd9000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'd9000000-0000-4000-8000-000000000002';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d9000000-0000-4000-8000-0000000000a1', 'tiktok', 'pkg-a', 'Toko Lama'),
  ('d9000000-0000-4000-8000-0000000000a2', 'tiktok', 'pkg-b', 'Toko Paket');
insert into public.store_sellers (store_id, seller_id) values
  ('d9000000-0000-4000-8000-0000000000a1', 'd9000000-0000-4000-8000-000000000002');
insert into public.master_products (sku, display_name, process_in_warehouse, supplied_by_seller) values
  ('PKG-JAS', 'Jas', true, false), ('PKG-ROMPI', 'Rompi', true, false),
  ('PKG-KEMEJA', 'Kemeja', true, false), ('PKG-BATIK', 'Batik', false, true);

-- lama1 dan lama2 menahan jas dan rompi sambil menunggu kemeja. x dan y satu paket, sama-sama kurang.
-- p dan q satu paket, q menunggu barang seller. m dan n satu paket, stok hanya cukup untuk salah satunya.
insert into public.orders (id, store_id, external_order_id, ordered_at, ship_by, source_status, source_updated_at, items, packages)
select ('d9000000-0000-4000-8000-0000000000' || v.id)::uuid, ('d9000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'pkg-' || v.name, now() - v.age * interval '1 hour', now() + v.due * interval '1 hour', 'AWAITING_COLLECTION', now(),
  (select jsonb_agg(jsonb_build_object('sku', 'PKG-' || i.sku, 'product', i.sku, 'quantity', i.qty))
    from jsonb_to_recordset(v.items::jsonb) as i(sku text, qty integer)),
  jsonb_build_array(jsonb_build_object('id', v.package))
from (values
  ('b1', 'a1', 'lama1', 20, 50, '[{"sku":"JAS","qty":2},{"sku":"KEMEJA","qty":1}]', 'P1'),
  ('b2', 'a1', 'lama2', 19, 60, '[{"sku":"JAS","qty":1},{"sku":"ROMPI","qty":1},{"sku":"KEMEJA","qty":1}]', 'P2'),
  ('c1', 'a2', 'x', 10, 4, '[{"sku":"JAS","qty":1}]', 'PX'),
  ('c2', 'a2', 'y', 9, 4, '[{"sku":"JAS","qty":1},{"sku":"ROMPI","qty":1}]', 'PX'),
  ('c3', 'a2', 'p', 8, 4, '[{"sku":"JAS","qty":1}]', 'PP'),
  ('c4', 'a2', 'q', 7, 4, '[{"sku":"JAS","qty":1},{"sku":"BATIK","qty":1}]', 'PP'),
  ('c5', 'a2', 'm', 6, 4, '[{"sku":"JAS","qty":1}]', 'PM'),
  ('c6', 'a2', 'n', 5, 4, '[{"sku":"ROMPI","qty":2}]', 'PM')
) as v(id, store, name, age, due, items, package);

create temp table before_state (order_id uuid, sku text, from_rak integer, to_cut integer);
create function pg_temp.oid(p_name text) returns uuid language sql security definer as $$
  select id from public.orders where external_order_id = 'pkg-' || p_name;
$$;
create function pg_temp.rak(p_name text, p_sku text) returns integer language sql security definer as $$
  select a.from_rak from wms_private.pipeline_allocation() a
  where a.order_id = pg_temp.oid(p_name) and a.sku = 'PKG-' || p_sku;
$$;
create function pg_temp.changed() returns boolean language sql security definer as $$
  select exists (
    (select order_id, sku, from_rak, to_cut from wms_private.pipeline_allocation() except table before_state)
    union all
    (table before_state except select order_id, sku, from_rak, to_cut from wms_private.pipeline_allocation())
  );
$$;
create function pg_temp.slots() returns integer language sql security definer as $$
  select count(*)::integer from public.order_stock_slots;
$$;
create function pg_temp.ready(p_name text) returns boolean language sql security definer as $$
  select ready from wms_private.packing_readiness() where order_id = pg_temp.oid(p_name);
$$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
set local request.jwt.claim.sub = 'd9000000-0000-4000-8000-000000000001';
select public.record_stock_movement('PKG-JAS', 'receipt', 3, null), public.record_stock_movement('PKG-ROMPI', 'receipt', 1, null);
reset role;
insert into before_state select order_id, sku, from_rak, to_cut from wms_private.pipeline_allocation();
set local role authenticated;

do $$
declare
  v_preview jsonb;
begin
  if pg_temp.rak('lama1', 'JAS') <> 2 or pg_temp.rak('lama2', 'ROMPI') <> 1 or pg_temp.rak('x', 'JAS') <> 0 then
    raise exception 'Fixture allocation is wrong';
  end if;
  v_preview := public.get_priority_preview(pg_temp.oid('x'));
  if v_preview->>'blocker' is not null or v_preview->'packageOrders' <> '["pkg-y"]'::jsonb
    or jsonb_array_length(v_preview->'sources') <> 2 then
    raise exception 'Package preview is wrong: %', v_preview;
  end if;
  -- Barang seller pada pesanan satu paket tetap menahan, dan paket tidak dipenuhi sebagian.
  if public.get_priority_preview(pg_temp.oid('p'))->>'blocker' <> 'combined'
    or public.get_priority_preview(pg_temp.oid('q'))->>'blocker' <> 'seller_goods'
    or public.get_priority_preview(pg_temp.oid('m'))->>'blocker' <> 'no_stock' then
    raise exception 'Package blockers are wrong';
  end if;
  begin
    perform public.prioritize_order(pg_temp.oid('m'), 'Batas kirim hari ini');
    raise exception 'A package that stays incomplete was prioritized';
  exception when check_violation then null;
  end;
  if pg_temp.changed() or pg_temp.slots() <> 0 then raise exception 'A refused package moved stock'; end if;

  -- Pesanan pasangan tidak ikut didahulukan tanpa konfirmasi, karena bisa jadi salah klik.
  begin
    perform public.prioritize_order(pg_temp.oid('x'), 'Batas kirim hari ini');
    raise exception 'A package was prioritized without confirmation';
  exception when check_violation then
    if sqlerrm not like '%confirmation%' then raise; end if;
  end;
  if pg_temp.changed() or pg_temp.slots() <> 0 then raise exception 'An unconfirmed package moved stock'; end if;

  perform public.prioritize_order(pg_temp.oid('x'), 'Batas kirim hari ini', true);
  if not pg_temp.ready('x') or not pg_temp.ready('y') then raise exception 'The package is not ready'; end if;
  if pg_temp.rak('lama1', 'JAS') + pg_temp.rak('lama2', 'JAS') <> 1 or pg_temp.rak('lama2', 'ROMPI') <> 0
    or pg_temp.rak('p', 'JAS') <> 0 or pg_temp.rak('n', 'ROMPI') <> 0 then
    raise exception 'Stock moved from the wrong order';
  end if;
  if public.get_order_priorities(pg_temp.oid('y'))->0->'packageOrders' <> '["pkg-x"]'::jsonb
    or public.get_order_priorities(pg_temp.oid('lama2'))->0->'packageOrders' <> '[]'::jsonb then
    raise exception 'Package notes are wrong';
  end if;

  -- Dibatalkan dari pesanan mana pun di paket, semuanya kembali.
  perform public.cancel_order_priority(pg_temp.oid('y'));
  if pg_temp.changed() or pg_temp.slots() <> 0 then raise exception 'Cancelling did not restore the package'; end if;
  begin
    perform public.cancel_order_priority(pg_temp.oid('x'));
    raise exception 'A package priority was cancelled twice';
  exception when no_data_found then null;
  end;

  -- Pesanan yang sudah dipacking tidak ikut dibatalkan.
  perform public.prioritize_order(pg_temp.oid('y'), 'Batas kirim hari ini', true);
  perform public.mark_label_printed(pg_temp.oid('x'), 'PX');
  perform public.pack_order(pg_temp.oid('x'));
  if not pg_temp.ready('y') then raise exception 'Packing one order broke the package'; end if;
  perform public.cancel_order_priority(pg_temp.oid('y'));
  if pg_temp.rak('lama2', 'ROMPI') <> 1 or pg_temp.rak('lama1', 'JAS') + pg_temp.rak('lama2', 'JAS') <> 2 then
    raise exception 'A partly packed package was not cancelled correctly';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(public.get_order_priorities(pg_temp.oid('x'))) as n(note)
    where n.note->>'cancelledAt' is null
  ) then
    raise exception 'A packed priority was cancelled';
  end if;
  perform public.unpack_order(pg_temp.oid('x'));
  perform public.cancel_order_priority(pg_temp.oid('x'));
  if pg_temp.changed() or pg_temp.slots() <> 0 then raise exception 'The queue did not return to its order'; end if;
  perform public.prioritize_order(pg_temp.oid('x'), 'Batas kirim hari ini', true);
end;
$$;

-- Jika satu pesanan batal di marketplace, hanya gilirannya yang lepas.
reset role;
update public.orders set source_status = 'CANCELLED' where external_order_id = 'pkg-x';
do $$
begin
  if not pg_temp.ready('y') or pg_temp.rak('lama1', 'JAS') + pg_temp.rak('lama2', 'JAS') <> 2 then
    raise exception 'A cancelled order changed the rest of its package';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'd9000000-0000-4000-8000-000000000002';
do $$
begin
  if not exists (select 1 from public.get_seller_priority_notes()) then raise exception 'Seller cannot see the note'; end if;
  if public.get_priority_preview(pg_temp.oid('y')) is not null then raise exception 'Seller can read the preview'; end if;
  begin
    perform public.cancel_order_priority(pg_temp.oid('y'));
    raise exception 'Seller can cancel a priority';
  exception when insufficient_privilege then null;
  end;
  begin
    perform wms_private.priority_orders(pg_temp.oid('y'));
    raise exception 'Private function is callable';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
