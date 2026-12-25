begin;

insert into auth.users (id, email) values
  ('b8000000-0000-4000-8000-000000000001', 'contents-owner@fixture.invalid'),
  ('b8000000-0000-4000-8000-000000000002', 'contents-admin@fixture.invalid');
update public.profiles set role = 'owner' where id = 'b8000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'b8000000-0000-4000-8000-000000000002';

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b8000000-0000-4000-8000-0000000000a1', 'shopee', 'contents-shop', 'Toko Isi Paket');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('CTN-SET', 'Setelan L', true), ('CTN-SET2', 'Setelan M', true), ('CTN-JAS', 'Jas L', true),
  ('CTN-C33', 'Celana 33', true), ('CTN-C35', 'Celana 35', false);
insert into public.product_components (bundle_sku, component_sku, quantity) values
  ('CTN-SET', 'CTN-JAS', 1), ('CTN-SET', 'CTN-C33', 1), ('CTN-SET2', 'CTN-JAS', 1);
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('b8000000-0000-4000-8000-0000000000b1', 'b8000000-0000-4000-8000-0000000000a1', 'contents-1', now(), 'READY_TO_SHIP', now(),
    '[{"sku":"CTN-SET","product":"Setelan","variant":"L","quantity":2,"productId":"1","variantId":"2"},
      {"sku":"CTN-JAS","product":"Jas","variant":"L","quantity":1,"productId":"3","variantId":"4"}]'),
  ('b8000000-0000-4000-8000-0000000000b2', 'b8000000-0000-4000-8000-0000000000a1', 'contents-2', now(), 'READY_TO_SHIP', now(),
    '[{"sku":"CTN-SET","product":"Setelan","variant":"L","quantity":1,"productId":"1","variantId":"2","contents":[{"sku":"CTN-C35","quantity":9}]}]');

create temporary table keys on commit drop as
  select work_items->0->>'lineKey' as bundle, work_items->1->>'lineKey' as single
  from public.orders where id = 'b8000000-0000-4000-8000-0000000000b1';
grant select on keys to authenticated;
create function pg_temp.needs(p_order uuid) returns jsonb language sql as $$
  select jsonb_object_agg(l->>'sku', l->'quantity')
  from public.get_order_detail(p_order) d, jsonb_array_elements(d.lines) l;
$$;

update public.orders set source_status = 'PROCESSED', packages = jsonb_build_array(jsonb_build_object('id', external_order_id))
  where external_order_id in ('contents-1');
set local role authenticated;
set local request.jwt.claim.sub = 'b8000000-0000-4000-8000-000000000002';
do $$
begin
  perform public.correct_order_item('b8000000-0000-4000-8000-0000000000b1', (select bundle from keys), 'x', 'CTN-SET', 2,
    '[{"sku":"CTN-JAS","quantity":2}]');
  raise exception 'Seller can change bundle contents';
exception when insufficient_privilege then null;
end;
$$;

set local request.jwt.claim.sub = 'b8000000-0000-4000-8000-000000000001';
do $$
declare
  v_order uuid := 'b8000000-0000-4000-8000-0000000000b1';
  v_bad jsonb;
begin
  foreach v_bad in array array['[]', '{}', '[1]', '[{"sku":"CTN-JAS","quantity":0}]', '[{"sku":"CTN-JAS","quantity":1.5}]',
    '[{"sku":"CTN-JAS"}]', '[{"sku":"CTN-JAS","quantity":1},{"sku":"CTN-JAS","quantity":1}]',
    '[{"sku":"CTN-SET2","quantity":1}]', '[{"sku":"TIDAK-ADA","quantity":1}]', '[{"quantity":1}]']::jsonb[] loop
    begin
      perform public.correct_order_item(v_order, (select bundle from keys), 'x', 'CTN-SET', 2, v_bad);
      raise exception 'Invalid contents were accepted: %', v_bad;
    exception when check_violation or no_data_found then null;
    end;
  end loop;
  begin
    perform public.correct_order_item(v_order, (select single from keys), 'x', 'CTN-JAS', 1, '[{"sku":"CTN-C35","quantity":1}]');
    raise exception 'A single product received contents';
  exception when check_violation then null;
  end;

  -- Dua paket, hanya satu yang memakai celana 35. Jas satuan di pesanan yang sama tetap dijumlahkan.
  perform public.correct_order_item(v_order, (select bundle from keys), 'Pembeli minta celana 35', 'CTN-SET', 2,
    '[{"sku":"CTN-JAS","quantity":2},{"sku":"CTN-C33","quantity":1},{"sku":"CTN-C35","quantity":1}]');
  if pg_temp.needs(v_order) <> '{"CTN-JAS":3,"CTN-C33":1,"CTN-C35":1}' then
    raise exception 'Custom contents do not reach the warehouse: %', pg_temp.needs(v_order);
  end if;
  if pg_temp.needs('b8000000-0000-4000-8000-0000000000b2') <> '{"CTN-JAS":1,"CTN-C33":1}' then
    raise exception 'Another order changed or marketplace data set the contents';
  end if;
  if (select jsonb_array_length(items->0->'components') from public.get_order_detail(v_order)) <> 3
    or (select corrections->0->'components'->2->>'sku' from public.get_order_detail(v_order)) <> 'CTN-C35' then
    raise exception 'Custom contents are not shown';
  end if;
  if not (select process_in_warehouse from public.master_products where sku = 'CTN-C35') then
    raise exception 'Replacement was not activated for the warehouse';
  end if;
end;
$$;

-- Sinkronisasi ulang dan perubahan Produk Master tidak menghapus isi khusus.
reset role;
update public.orders set items = jsonb_build_array(items->1, items->0) where id = 'b8000000-0000-4000-8000-0000000000b1';
update public.product_components set quantity = 5 where bundle_sku = 'CTN-SET' and component_sku = 'CTN-C33';
set local role authenticated;
do $$
declare
  v_order uuid := 'b8000000-0000-4000-8000-0000000000b1';
begin
  if pg_temp.needs(v_order) <> '{"CTN-JAS":3,"CTN-C33":1,"CTN-C35":1}' then
    raise exception 'Custom contents were lost after sync';
  end if;
  perform public.correct_order_item(v_order, (select bundle from keys), 'Batal');
  if pg_temp.needs(v_order) <> '{"CTN-JAS":3,"CTN-C33":10}' then
    raise exception 'Contents were not reverted';
  end if;
  perform public.correct_order_item(v_order, (select bundle from keys), 'Celana 35', 'CTN-SET', 2,
    '[{"sku":"CTN-JAS","quantity":2},{"sku":"CTN-C35","quantity":2}]');
  perform public.record_stock_movement('CTN-JAS', 'receipt', 3);
  perform public.record_stock_movement('CTN-C35', 'receipt', 5);
  perform public.mark_label_printed(v_order, 'contents-1');
  perform public.pack_order(v_order);
  begin
    perform public.correct_order_item(v_order, (select bundle from keys), 'telat', 'CTN-SET', 2, '[{"sku":"CTN-JAS","quantity":1}]');
    raise exception 'A packed order was changed';
  exception when check_violation then null;
  end;
end;
$$;

reset role;
do $$
begin
  if (select on_hand from public.stock_levels where sku = 'CTN-C35') <> 3
    or (select on_hand from public.stock_levels where sku = 'CTN-JAS') <> 0 then
    raise exception 'Packing used the wrong contents';
  end if;
end;
$$;

rollback;
