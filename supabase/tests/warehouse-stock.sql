begin;

insert into auth.users (id, email) values
  ('6a4c3f1e-2b7d-4c55-9a0e-1f2d3c4b5a61', 'stock-owner@fixture.invalid'),
  ('7b5d4a2f-3c8e-4d66-8b1f-2a3e4d5c6b72', 'stock-warehouse@fixture.invalid'),
  ('8c6e5b3a-4d9f-4e77-9c2a-3b4f5e6d7c83', 'stock-guest@fixture.invalid');

insert into public.profiles (id, role) values
  ('6a4c3f1e-2b7d-4c55-9a0e-1f2d3c4b5a61', 'owner'),
  ('7b5d4a2f-3c8e-4d66-8b1f-2a3e4d5c6b72', 'warehouse_admin'),
  ('8c6e5b3a-4d9f-4e77-9c2a-3b4f5e6d7c83', 'guest')
on conflict (id) do update set role = excluded.role;

insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('STK-A', 'Kemeja navy L', true),
  ('STK-B', 'Kemeja putih M', false);

set local role authenticated;
set local request.jwt.claim.sub = '7b5d4a2f-3c8e-4d66-8b1f-2a3e4d5c6b72';

do $$
begin
  if (select on_hand from public.get_stock_levels('STK-A')) <> 0 then
    raise exception 'New warehouse product does not start at zero';
  end if;
  if exists (select 1 from public.get_stock_levels('STK-B')) then
    raise exception 'Product outside the warehouse is listed without stock';
  end if;

  perform public.record_stock_movement('STK-A', 'receipt', 10, '  Setoran finishing  ');
  perform public.record_stock_movement('STK-A', 'issue', 3, null);
  if (select stock_on_hand from public.record_stock_movement('STK-A', 'count', 5, 'Opname rak')) <> 5 then
    raise exception 'Stock count does not set the counted balance';
  end if;

  if (select on_hand from public.get_stock_levels('stk-a')) <> 5 then
    raise exception 'Stock level search or balance is wrong';
  end if;
  if (select array_agg(quantity_delta order by recorded_at, id) from public.get_stock_movements('STK-A')) is null
    or (select sum(quantity_delta) from public.get_stock_movements('STK-A')) <> 5 then
    raise exception 'Stock history does not add up to the balance';
  end if;
  if (select counted_quantity from public.get_stock_movements('STK-A') where kind = 'count') <> 5
    or (select quantity_delta from public.get_stock_movements('STK-A') where kind = 'count') <> -2 then
    raise exception 'Stock count does not record the counted quantity and difference';
  end if;
  if (select note from public.get_stock_movements('STK-A') where kind = 'receipt') <> 'Setoran finishing' then
    raise exception 'Stock note is not trimmed';
  end if;

  begin
    perform public.record_stock_movement('STK-A', 'issue', 6, null);
    raise exception 'Stock went below zero';
  exception when check_violation then null;
  end;
  begin
    perform public.record_stock_movement('STK-A', 'receipt', 0, null);
    raise exception 'Zero receipt was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.record_stock_movement('STK-B', 'receipt', 1, null);
    raise exception 'Stock was recorded for a product outside the warehouse';
  exception when no_data_found then null;
  end;
  begin
    perform public.record_stock_movement('STK-X', 'receipt', 1, null);
    raise exception 'Stock was recorded for an unknown SKU';
  exception when no_data_found then null;
  end;
end;
$$;

do $$
begin
  begin
    perform 1 from public.stock_movements;
    raise exception 'Warehouse admin can read the stock ledger table directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.stock_levels set on_hand = 99;
    raise exception 'Warehouse admin can change stock without a movement';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '6a4c3f1e-2b7d-4c55-9a0e-1f2d3c4b5a61';

do $$
begin
  perform public.record_stock_movement('STK-A', 'receipt', 2, null);
  if (select on_hand from public.get_stock_levels('STK-A')) <> 7 then
    raise exception 'Owner cannot record stock';
  end if;
end;
$$;

reset role;
update public.master_products set process_in_warehouse = false where sku = 'STK-A';
set local role authenticated;

do $$
begin
  if (select on_hand from public.get_stock_levels('STK-A')) <> 7 then
    raise exception 'Deactivated product with stock disappeared from the stock list';
  end if;
end;
$$;

set local request.jwt.claim.sub = '8c6e5b3a-4d9f-4e77-9c2a-3b4f5e6d7c83';

do $$
begin
  if exists (select 1 from public.get_stock_levels()) or exists (select 1 from public.get_stock_movements('STK-A')) then
    raise exception 'Guest can read warehouse stock';
  end if;
  begin
    perform public.record_stock_movement('STK-A', 'receipt', 1, null);
    raise exception 'Guest can record stock';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
