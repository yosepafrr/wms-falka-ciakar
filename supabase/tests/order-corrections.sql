begin;

insert into auth.users (id, email) values
  ('b2000000-0000-4000-8000-000000000001', 'correct-owner@fixture.invalid'),
  ('b2000000-0000-4000-8000-000000000002', 'correct-admin@fixture.invalid'),
  ('b2000000-0000-4000-8000-000000000003', 'correct-guest@fixture.invalid');
update public.profiles set role = 'owner' where id = 'b2000000-0000-4000-8000-000000000001';
update public.profiles set role = 'warehouse_admin' where id = 'b2000000-0000-4000-8000-000000000002';

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b2000000-0000-4000-8000-0000000000a1', 'tiktok', 'correct-shop', 'Toko Koreksi');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('COR-M', 'Kemeja M', true), ('COR-L', 'Kemeja L', true);
-- TikTok mengirim satu baris per unit, jadi dua baris pertama identik.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('b2000000-0000-4000-8000-0000000000b1', 'b2000000-0000-4000-8000-0000000000a1', 'correct-1', now(), 'AWAITING_SHIPMENT', now(),
    '[{"sku":"COR-M","product":"Kemeja","variant":"M","quantity":1,"productId":"1","variantId":"2"},
      {"sku":"COR-M","product":"Kemeja","variant":"M","quantity":1,"productId":"1","variantId":"2"},
      {"sku":null,"product":"Tanpa SKU","variant":null,"quantity":1,"productId":"3","variantId":"4"}]');

create temporary table line_keys on commit drop as
  select ordinality as n, item->>'lineKey' as line_key
  from public.orders o, jsonb_array_elements(o.work_items) with ordinality as l(item, ordinality)
  where o.id = 'b2000000-0000-4000-8000-0000000000b1';
grant select on line_keys to authenticated;

update public.orders set source_status = 'AWAITING_COLLECTION', packages = jsonb_build_array(jsonb_build_object('id', external_order_id))
  where external_order_id in ('correct-1');
set local role authenticated;
set local request.jwt.claim.sub = 'b2000000-0000-4000-8000-000000000003';
do $$
begin
  begin
    perform public.correct_order_item('b2000000-0000-4000-8000-0000000000b1', (select line_key from line_keys where n = 1), 'x', 'COR-L', 1);
    raise exception 'Guest can correct orders';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.get_order_detail('b2000000-0000-4000-8000-0000000000b1')) then
    raise exception 'Guest can read an order';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'b2000000-0000-4000-8000-000000000002';
do $$
begin
  if not (select can_correct from public.get_order_detail('b2000000-0000-4000-8000-0000000000b1')) then
    raise exception 'Warehouse admin does not see the correction action';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'b2000000-0000-4000-8000-000000000001';
do $$
begin
  if (select count(distinct line_key) from line_keys) <> 3 then
    raise exception 'Order lines share an identity';
  end if;
  begin
    perform public.correct_order_item('b2000000-0000-4000-8000-0000000000b1', (select line_key from line_keys where n = 1), ' ', 'COR-L', 1);
    raise exception 'Correction without a reason was accepted';
  exception when check_violation then null;
  end;
  perform public.correct_order_item('b2000000-0000-4000-8000-0000000000b1', (select line_key from line_keys where n = 2), 'Pembeli minta L', 'COR-L', 3);
  perform public.correct_order_item('b2000000-0000-4000-8000-0000000000b1', (select line_key from line_keys where n = 3), 'SKU kosong', 'COR-M', 1);
  if (select jsonb_object_agg(l->>'sku', l->'quantity') from public.get_order_detail('b2000000-0000-4000-8000-0000000000b1') d,
      jsonb_array_elements(d.lines) l) <> '{"COR-M":2,"COR-L":3}' then
    raise exception 'Correction does not reach the warehouse lines';
  end if;
end;
$$;

-- Sinkronisasi ulang dengan urutan baris berbeda mempertahankan koreksi dan data asli.
reset role;
update public.orders set items = jsonb_build_array(items->2, items->0, items->1), source_updated_at = now()
  where id = 'b2000000-0000-4000-8000-0000000000b1';
set local role authenticated;
do $$
declare
  v_items jsonb;
begin
  select items into v_items from public.get_order_detail('b2000000-0000-4000-8000-0000000000b1');
  if v_items->0->>'sku' <> 'COR-M' or v_items->1->>'sku' <> 'COR-M' or v_items->2->>'sku' <> 'COR-L'
    or v_items->2->>'originalSku' <> 'COR-M' or (v_items->2->>'originalQuantity')::integer <> 1
    or v_items->2->>'product' <> 'Kemeja L' or v_items->2->>'variant' is not null then
    raise exception 'Correction was lost after sync: %', v_items;
  end if;
  if (select items->1->>'sku' from public.orders where id = 'b2000000-0000-4000-8000-0000000000b1') <> 'COR-M' then
    raise exception 'Marketplace data was overwritten';
  end if;

  perform public.correct_order_item('b2000000-0000-4000-8000-0000000000b1', (select line_key from line_keys where n = 2), 'Batal koreksi');
  select items into v_items from public.get_order_detail('b2000000-0000-4000-8000-0000000000b1');
  if v_items->2->>'sku' <> 'COR-M' or v_items->2 ? 'corrected' then
    raise exception 'Correction was not reverted';
  end if;
  if (select jsonb_array_length(corrections) from public.get_order_detail('b2000000-0000-4000-8000-0000000000b1')) <> 3 then
    raise exception 'Correction history is incomplete';
  end if;

  perform public.record_stock_movement('COR-M', 'receipt', 3);
  perform public.mark_label_printed('b2000000-0000-4000-8000-0000000000b1', 'correct-1');
  perform public.pack_order('b2000000-0000-4000-8000-0000000000b1');
  begin
    perform public.correct_order_item('b2000000-0000-4000-8000-0000000000b1', (select line_key from line_keys where n = 1), 'telat', 'COR-L', 1);
    raise exception 'A packed order was corrected';
  exception when check_violation then null;
  end;
end;
$$;

rollback;
