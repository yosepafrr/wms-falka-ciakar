begin;

insert into auth.users (id, email) values
  ('204351a6-1849-4f3a-aa5f-3bd216b66417', 'owner@fixture.invalid'),
  ('25eef814-ff15-4756-9656-81de6ac0c9c2', 'warehouse@fixture.invalid'),
  ('e1eb91b5-72ed-419d-bc84-3280f63b5150', 'no-profile@fixture.invalid');

insert into public.profiles (id, role) values
  ('204351a6-1849-4f3a-aa5f-3bd216b66417', 'owner'),
  ('25eef814-ff15-4756-9656-81de6ac0c9c2', 'warehouse_admin')
on conflict (id) do update set role = excluded.role;

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('9e7bbdbb-0b4c-4e28-8766-a3a6bd5ab491', 'shopee', 'test-shopee', 'Toko Uji Shopee'),
  ('f5e14ebd-3d0d-45f1-9445-4101b1b1cd0b', 'tiktok', 'test-tiktok', 'Toko Uji TikTok');

insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('9e7bbdbb-0b4c-4e28-8766-a3a6bd5ab491', 'product-fixture-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"SKU-A","product":"Kemeja navy","quantity":2},{"sku":"SKU-B","product":"Kemeja putih","quantity":1},{"sku":null,"product":"Tanpa SKU","quantity":1}]'),
  ('f5e14ebd-3d0d-45f1-9445-4101b1b1cd0b', 'product-fixture-2', now(), 'AWAITING_SHIPMENT', now(), '[{"sku":"SKU-A","product":"Kemeja navy","quantity":1}]');

set local role authenticated;
set local request.jwt.claim.sub = '204351a6-1849-4f3a-aa5f-3bd216b66417';

do $$
begin
  if (select count(*) from public.marketplace_products where sku = 'SKU-A') <> 2 then
    raise exception 'Owner cannot see the same marketplace SKU in both stores';
  end if;
  if exists(select 1 from public.marketplace_products where display_name = 'Tanpa SKU') then
    raise exception 'Marketplace product without SKU was indexed';
  end if;
end;
$$;

insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('SKU-A','Kemeja navy',true), ('SKU-B','Kemeja putih',false);

set local request.jwt.claim.sub = '25eef814-ff15-4756-9656-81de6ac0c9c2';

do $$
begin
  if exists (select 1 from public.master_products) or exists (select 1 from public.marketplace_products) then
    raise exception 'Warehouse admin can read the owner catalog';
  end if;
  begin
    insert into public.master_products (sku, display_name) values ('SKU-C','Tidak diizinkan');
    raise exception 'Warehouse admin can write the master catalog';
  exception when insufficient_privilege then
    null;
  end;
  if (select count(*) from public.get_warehouse_orders() where external_order_id like 'product-fixture-%' and jsonb_array_length(items) = 1 and items->0->>'sku' = 'SKU-A') <> 2 then
    raise exception 'Warehouse feed does not retain only eligible lines across stores';
  end if;
  if (select jsonb_array_length(items) from public.orders where external_order_id = 'product-fixture-1') <> 3 then
    raise exception 'Warehouse filter changed the original order';
  end if;
end;
$$;

set local request.jwt.claim.sub = '204351a6-1849-4f3a-aa5f-3bd216b66417';
update public.master_products set process_in_warehouse = false where sku = 'SKU-A';

do $$
begin
  if exists(select 1 from public.get_warehouse_orders() where external_order_id like 'product-fixture-%') then
    raise exception 'Inactive SKU is still in the warehouse feed';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'e1eb91b5-72ed-419d-bc84-3280f63b5150';

do $$
begin
  if exists(select 1 from public.get_warehouse_orders()) then
    raise exception 'User without profile can read the warehouse feed';
  end if;
end;
$$;

rollback;
