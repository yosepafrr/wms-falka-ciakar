begin;

insert into auth.users (id, email) values
  ('9d7f6c4b-5e0a-4f88-8d3b-4c5a6f7e8d94', 'pack-warehouse@fixture.invalid'),
  ('ae8a7d5c-6f1b-4a99-9e4c-5d6b7a8f9ea5', 'pack-guest@fixture.invalid');

insert into public.profiles (id, role) values
  ('9d7f6c4b-5e0a-4f88-8d3b-4c5a6f7e8d94', 'warehouse_admin'),
  ('ae8a7d5c-6f1b-4a99-9e4c-5d6b7a8f9ea5', 'guest')
on conflict (id) do update set role = excluded.role;

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('b1c2d3e4-0000-4000-8000-000000000001', 'shopee', 'pack-shopee', 'Toko Pack Shopee'),
  ('b1c2d3e4-0000-4000-8000-000000000002', 'tiktok', 'pack-tiktok', 'Toko Pack TikTok');

insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('PCK-A', 'Kemeja pack A', true),
  ('PCK-B', 'Kemeja pack B', false);

-- X lebih lama dari Y. Z belum dibayar, W sudah batal.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('c1000000-0000-4000-8000-00000000000a', 'b1c2d3e4-0000-4000-8000-000000000001', 'pack-x', now() - interval '2 hours', 'READY_TO_SHIP', now(),
    '[{"sku":"PCK-A","product":"A","quantity":3},{"sku":"PCK-A","product":"A","quantity":1},{"sku":"PCK-B","product":"B","quantity":9}]'),
  ('c1000000-0000-4000-8000-00000000000b', 'b1c2d3e4-0000-4000-8000-000000000002', 'pack-y', now() - interval '1 hour', 'AWAITING_SHIPMENT', now(),
    '[{"sku":"PCK-A","product":"A","quantity":4}]'),
  ('c1000000-0000-4000-8000-00000000000c', 'b1c2d3e4-0000-4000-8000-000000000001', 'pack-z', now(), 'UNPAID', now(),
    '[{"sku":"PCK-A","product":"A","quantity":10}]'),
  ('c1000000-0000-4000-8000-00000000000d', 'b1c2d3e4-0000-4000-8000-000000000002', 'pack-w', now(), 'CANCELLED', now(),
    '[{"sku":"PCK-A","product":"A","quantity":10}]');

set local role authenticated;
set local request.jwt.claim.sub = '9d7f6c4b-5e0a-4f88-8d3b-4c5a6f7e8d94';

do $$
begin
  perform public.record_stock_movement('PCK-A', 'receipt', 5, null);

  if (select row(on_hand, reserved, available) from public.get_stock_levels('PCK-A')) <> row(5, 8, -3) then
    raise exception 'Reservation does not count only paid orders awaiting packing';
  end if;
  if (select count(*) from public.get_packing_queue() where external_order_id like 'pack-%') <> 2 then
    raise exception 'Packing queue does not contain exactly the paid orders';
  end if;
  if (select short_quantity from public.get_packing_queue() where external_order_id = 'pack-x') <> 0
    or (select short_quantity from public.get_packing_queue() where external_order_id = 'pack-y') <> 3 then
    raise exception 'Queue does not allocate stock first come first served';
  end if;
  if (select jsonb_array_length(items) from public.get_packing_queue() where external_order_id = 'pack-x') <> 1 then
    raise exception 'Queue shows non-warehouse lines or does not merge the same SKU';
  end if;

  begin
    perform public.pack_order('c1000000-0000-4000-8000-00000000000b');
    raise exception 'Newer order was packed ahead of an older order';
  exception when check_violation then null;
  end;
  begin
    perform public.pack_order('c1000000-0000-4000-8000-00000000000c');
    raise exception 'Unpaid order was packed';
  exception when check_violation then null;
  end;

  -- Barang di luar gudang pada pesanan campuran harus diterima dulu (ADR-025).
  perform public.set_seller_item_received(q.id, i->>'key', true)
    from public.get_packing_queue() q, jsonb_array_elements(q.seller_items) i where q.external_order_id = 'pack-x';
  begin
    perform public.pack_order('c1000000-0000-4000-8000-00000000000a');
    raise exception 'Packed before arranging shipment';
  exception when check_violation then
    if sqlerrm <> 'Shipment is not arranged' then raise; end if;
  end;
end;
$$;

reset role;
update public.orders set source_status = 'PROCESSED', packages = '[{"id":"PACK-1"},{"id":"PACK-2"}]'
  where id = 'c1000000-0000-4000-8000-00000000000a';
set local role authenticated;
do $$
begin
  perform public.mark_label_printed('c1000000-0000-4000-8000-00000000000a', 'PACK-1');
  if (select ready from public.get_packing_queue() where id = 'c1000000-0000-4000-8000-00000000000a') then
    raise exception 'An order with an unprinted package is ready';
  end if;
  begin
    perform public.pack_order('c1000000-0000-4000-8000-00000000000a');
    raise exception 'Packed before printing all labels';
  exception when check_violation then
    if sqlerrm <> 'Shipping labels are not printed' then raise; end if;
  end;
  if (select on_hand from public.get_stock_levels('PCK-A')) <> 5 then
    raise exception 'A rejected packing changed stock';
  end if;
  perform public.mark_label_printed('c1000000-0000-4000-8000-00000000000a', 'PACK-2');
  if not (select ready from public.get_packing_queue() where id = 'c1000000-0000-4000-8000-00000000000a') then
    raise exception 'The order is not ready after both labels were printed';
  end if;
  perform public.pack_order('c1000000-0000-4000-8000-00000000000a');
  if (select row(on_hand, reserved, available) from public.get_stock_levels('PCK-A')) <> row(1, 4, -3) then
    raise exception 'Packing does not move stock from reserved to shipped';
  end if;
  if exists (select 1 from public.get_packing_queue() where external_order_id = 'pack-x')
    or not exists (select 1 from public.get_packed_orders() where external_order_id = 'pack-x' and items->0->>'quantity' = '4') then
    raise exception 'Packed order is not moved to the packed list';
  end if;
  begin
    perform public.pack_order('c1000000-0000-4000-8000-00000000000a');
    raise exception 'Order was packed twice';
  exception when unique_violation then null;
  end;
  begin
    perform public.record_stock_movement('PCK-A', 'pack', 1, null);
    raise exception 'Manual movement can use the packing kind';
  exception when check_violation then null;
  end;

  perform public.unpack_order('c1000000-0000-4000-8000-00000000000a');
  if (select row(on_hand, reserved) from public.get_stock_levels('PCK-A')) <> row(5, 8) then
    raise exception 'Undoing packing does not return stock and reservation';
  end if;
  perform public.pack_order('c1000000-0000-4000-8000-00000000000a');
  if (select on_hand from public.get_stock_levels('PCK-A')) <> 1 then
    raise exception 'Packing again after undo is wrong';
  end if;
  if (select count(*) from public.get_stock_movements('PCK-A') where external_order_id = 'pack-x') <> 3 then
    raise exception 'Packing history does not reference the order';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'ae8a7d5c-6f1b-4a99-9e4c-5d6b7a8f9ea5';

do $$
begin
  if exists (select 1 from public.get_packing_queue()) or exists (select 1 from public.get_packed_orders()) then
    raise exception 'Guest can read the packing queue';
  end if;
  begin
    perform public.unpack_order('c1000000-0000-4000-8000-00000000000a');
    raise exception 'Guest can undo packing';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
