begin;

insert into auth.users (id, email) values
  ('d8000000-0000-4000-8000-000000000001', 'return-admin@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000002', 'return-pic@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000003', 'return-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd8000000-0000-4000-8000-000000000001';
update public.profiles set role = 'pic_finishing' where id = 'd8000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id = 'd8000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d8000000-0000-4000-8000-0000000000a1', 'shopee', 'ret-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('RET-JAS', 'Jas retur', true), ('RET-CLN', 'Celana retur', true);

-- c1 dipacking di WMS dan memuat barang seller. c2 dikirim tanpa packing WMS. c3 belum dikirim. c4 batal tanpa pernah dipacking.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
select ('d8000000-0000-4000-8000-0000000000' || v.id)::uuid, 'd8000000-0000-4000-8000-0000000000a1',
  'RET-' || upper(v.id), now() - v.age * interval '1 hour', v.status, now(), v.items::jsonb,
  jsonb_build_array(jsonb_build_object('id', 'RPKG-' || v.id, 'trackingNumber', 'JTRET' || upper(v.id)))
from (values
  ('c1', 5, 'PROCESSED', '[{"sku":"RET-JAS","product":"Jas","quantity":3},{"sku":"RET-CLN","product":"Celana","quantity":1},{"sku":"BATIK","product":"Batik seller","quantity":1}]'),
  ('c2', 4, 'COMPLETED', '[{"sku":"RET-CLN","product":"Celana","quantity":2}]'),
  ('c3', 3, 'PROCESSED', '[{"sku":"RET-CLN","product":"Celana","quantity":1}]'),
  ('c4', 2, 'CANCELLED', '[{"sku":"RET-CLN","product":"Celana","quantity":1}]')
) as v(id, age, status, items);

create function pg_temp.fails(p_sql text, p_message text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like '%' || p_message || '%' then return; end if;
    raise exception 'Wrong error for %: %', p_sql, sqlerrm;
  end;
  raise exception 'Should have failed: %', p_sql;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000001';
do $$
declare
  c1 constant uuid := 'd8000000-0000-4000-8000-0000000000c1';
  v_key text;
begin
  perform public.record_stock_movement('RET-JAS', 'receipt', 3, null);
  perform public.record_stock_movement('RET-CLN', 'receipt', 1, null);
  select item->>'key' into v_key from public.get_order_detail(c1) d, jsonb_array_elements(d.seller_items) item;
  perform public.set_seller_item_received(c1, v_key, true);
  perform public.mark_label_printed(c1, 'RPKG-c1');
  perform public.pack_order(c1);
  -- Masih di gudang: harus lewat Batalkan packing.
  if (select state from public.find_return_orders('JTRETC1')) <> 'not_shipped' then raise exception 'Packed order can be returned'; end if;
  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L)', c1, 'customer_return',
    '[{"key":"sku:RET-JAS","good":1,"repair":0,"damaged":0}]'), 'not left');
end;
$$;
reset role;
update public.orders set source_status = 'SHIPPED' where external_order_id = 'RET-C1';
-- Isi Produk Master yang berubah sesudah packing tidak mengubah barang yang bisa kembali.
update public.master_products set process_in_warehouse = false where sku = 'RET-CLN';
set local role authenticated;
do $$
declare
  c1 constant uuid := 'd8000000-0000-4000-8000-0000000000c1';
  v_first uuid;
  v_second uuid;
begin
  if (select string_agg(item->>'key' || '=' || (item->>'quantity'), ',' order by item->>'key')
      from public.find_return_orders(' jtretc1 ') f, jsonb_array_elements(f.items) item where f.state = 'open')
    is distinct from 'seller:BATIK=1,sku:RET-CLN=1,sku:RET-JAS=3' then
    raise exception 'Return items are wrong: %', (select items from public.find_return_orders('JTRETC1'));
  end if;

  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L)', c1, 'customer_return', v.items), v.message)
  from (values
    ('[{"key":"sku:RET-JAS","good":4,"repair":0,"damaged":0}]', 'out of range'),
    ('[{"key":"sku:RET-JAS","good":0,"repair":0,"damaged":0}]', 'out of range'),
    ('[{"key":"sku:RET-JAS","good":0,"repair":1,"damaged":0}]', 'note is required'),
    ('[{"key":"sku:RET-JAS","good":0,"repair":0,"damaged":1,"note":" x "}]', 'note is required'),
    ('[{"key":"sku:LAIN","good":1,"repair":0,"damaged":0}]', 'not found'),
    ('[{"key":"seller:BATIK","good":0,"repair":1,"damaged":0,"note":"sobek"}]', 'not repaired'),
    ('[{"key":"sku:RET-JAS","good":-1,"repair":0,"damaged":2}]', 'not valid'),
    ('[{"key":"sku:RET-JAS","good":1,"repair":0,"damaged":0},{"key":"sku:RET-JAS","good":1,"repair":0,"damaged":0}]', 'not valid'),
    ('[]', 'not valid')
  ) as v(items, message);
  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L)', c1, 'lain', '[]'), 'reason');

  -- 1 bagus, 1 diperbaiki, 1 tidak layak, dan barang seller hanya dicatat.
  v_first := public.receive_order_return(c1, 'customer_return',
    '[{"key":"sku:RET-JAS","good":1,"repair":1,"damaged":1,"note":"Kancing lepas"},{"key":"seller:BATIK","good":1,"repair":0,"damaged":0}]');
  if (select on_hand from public.get_stock_levels('RET-JAS')) <> 1 then raise exception 'Good return is not on the shelf'; end if;
  if (select quantity || ':' || rework || ':' || rework_note || ':' || (sewer_id is null) from public.get_sewer_levels() where sku = 'RET-JAS')
    is distinct from '1:1:Kancing lepas:true' then raise exception 'Repair is not in finishing'; end if;
  if not exists (select 1 from public.get_stock_movements('RET-JAS') where kind = 'return' and quantity_delta = 1 and external_order_id = 'RET-C1') then
    raise exception 'Return movement is missing';
  end if;
  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L)', c1, 'customer_return',
    '[{"key":"sku:RET-JAS","good":1,"repair":0,"damaged":0}]'), 'out of range');
  perform pg_temp.fails(format('select public.unpack_order(%L)', c1), 'returned goods');
  if (select state from public.find_return_orders('RET-C1')) <> 'open' then raise exception 'Partial return should stay open'; end if;
  v_second := public.receive_order_return(c1, 'customer_return', '[{"key":"sku:RET-CLN","good":1,"repair":0,"damaged":0}]');
  if (select state from public.find_return_orders('RET-C1')) <> 'done' then raise exception 'Complete return is not done'; end if;
  if (select count(*) from public.get_order_returns(0, c1)) <> 2 then raise exception 'Return history is wrong'; end if;

  -- Batalkan yang pertama: rak, finishing, dan sisa yang bisa kembali pulih.
  perform public.cancel_order_return(v_first);
  if (select on_hand from public.get_stock_levels('RET-JAS')) <> 0
    or exists (select 1 from public.get_sewer_levels() where sku = 'RET-JAS') then raise exception 'Cancelled return kept its stock'; end if;
  perform pg_temp.fails(format('select public.cancel_order_return(%L)', v_first), 'already cancelled');
  perform public.receive_order_return(c1, 'failed_delivery', '[{"key":"sku:RET-JAS","good":2,"repair":1,"damaged":0,"note":"Noda"}]');
end;
$$;

-- PIC Finishing meloloskan barang retur, jadi penerimaannya tidak bisa dibatalkan lagi.
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000002';
do $$
begin
  if (select rework_note from public.get_sewer_levels() where sku = 'RET-JAS') is distinct from 'Noda' then raise exception 'PIC Finishing cannot see the return'; end if;
  perform public.record_production('RET-JAS', 'finish', 1);
  if exists (select 1 from public.get_order_returns()) or exists (select 1 from public.find_return_orders('RET-C1')) then
    raise exception 'PIC Finishing can read returns';
  end if;
  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L)', 'd8000000-0000-4000-8000-0000000000c1', 'customer_return', '[]'), 'access');
  perform pg_temp.fails(format('select public.cancel_order_return(%L)', gen_random_uuid()), 'access');
end;
$$;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_order_returns()) or exists (select 1 from public.find_return_orders('RET-C1')) then
    raise exception 'Seller can read returns';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000001';
do $$
declare
  v_id uuid;
begin
  if (select on_hand from public.get_stock_levels('RET-JAS')) <> 3 then raise exception 'Repaired return is not on the shelf'; end if;
  select id into v_id from public.get_order_returns() where reason = 'failed_delivery';
  perform pg_temp.fails(format('select public.cancel_order_return(%L)', v_id), 'already used');
  if (select on_hand from public.get_stock_levels('RET-JAS')) <> 3 then raise exception 'Failed cancel changed the stock'; end if;
  -- Barang bagus yang sudah keluar dari rak juga tidak bisa ditarik.
  perform public.record_stock_movement('RET-CLN', 'issue', 1, null);
  select r.id into v_id from public.get_order_returns() r, jsonb_array_elements(r.items) i
    where i->>'sku' = 'RET-CLN' and r.cancelled_at is null;
  perform pg_temp.fails(format('select public.cancel_order_return(%L)', v_id), 'already used');
end;
$$;
reset role;
update public.master_products set process_in_warehouse = true where sku = 'RET-CLN';
set local role authenticated;
do $$
begin
  if (select state || packed from public.find_return_orders('RET-C2')) <> 'openfalse'
    or (select state from public.find_return_orders('RET-C3')) <> 'not_shipped'
    or (select state from public.find_return_orders('RET-C4')) <> 'not_shipped' then raise exception 'Return state is wrong'; end if;
  perform public.receive_order_return('d8000000-0000-4000-8000-0000000000c2', 'customer_return', '[{"key":"sku:RET-CLN","good":2,"repair":0,"damaged":0}]');
  if (select on_hand from public.get_stock_levels('RET-CLN')) <> 2 then raise exception 'Unpacked order return is wrong'; end if;
  if exists (select 1 from public.find_return_orders('')) or exists (select 1 from public.find_return_orders(null)) then raise exception 'Empty code matched'; end if;
end;
$$;
reset role;
do $$
begin
  -- Rincian per penjahit selalu sama dengan saldo produksi.
  if exists (
    select 1 from public.production_levels p where p.sku like 'RET-%' and p.stage = 'finishing'
      and p.quantity <> (select coalesce(sum(quantity), 0) from public.sewer_levels l where l.sku = p.sku and l.stage = 'finishing')
  ) then raise exception 'Finishing levels do not match'; end if;
  if has_function_privilege('anon', 'public.receive_order_return(uuid, text, jsonb, uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.record_order_return(uuid, text, jsonb)', 'execute')
    or has_function_privilege('anon', 'public.find_return_orders(text)', 'execute')
    or has_function_privilege('authenticated', 'wms_private.returnable_lines(uuid)', 'execute')
    or has_table_privilege('authenticated', 'public.order_returns', 'select')
    or has_table_privilege('authenticated', 'public.order_return_items', 'select') then
    raise exception 'Return privileges are too open';
  end if;
end;
$$;

rollback;
