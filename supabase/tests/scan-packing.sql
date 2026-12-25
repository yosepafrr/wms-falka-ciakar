begin;

insert into auth.users (id, email) values
  ('d7000000-0000-4000-8000-000000000001', 'scan-admin@fixture.invalid'),
  ('d7000000-0000-4000-8000-000000000003', 'scan-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd7000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'd7000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d7000000-0000-4000-8000-0000000000a1', 'tiktok', 'scan-a', 'Toko A'),
  ('d7000000-0000-4000-8000-0000000000a2', 'shopee', 'scan-b', 'Toko B');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('SCN-A', 'Kemeja scan', true), ('SCN-X', 'Bukan gudang', false);

-- c1 dan c2 satu paket. c3 batal, b1 Shopee tanpa SKU gudang, b2 sudah dikirim.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages, buyer_message)
select ('d7000000-0000-4000-8000-0000000000' || v.id)::uuid, ('d7000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'SCN-' || upper(v.id), now() - v.age * interval '1 hour', v.status, now(),
  jsonb_build_array(jsonb_build_object('sku', v.sku, 'product', 'A', 'quantity', v.quantity)), v.packages::jsonb, v.note
from (values
  ('c1', 'a1', 5, 'AWAITING_COLLECTION', 'SCN-A', 1, '[{"id":"SPKG","trackingNumber":"JTSCAN1"}]', 'Bungkus kado'),
  ('c2', 'a1', 4, 'AWAITING_COLLECTION', 'SCN-A', 2, '[{"id":"SPKG","trackingNumber":"JTSCAN1"}]', null),
  ('c3', 'a1', 3, 'CANCELLED', 'SCN-A', 1, '[{"id":"SPKG3","trackingNumber":"JTSCAN3"}]', null),
  ('b1', 'a2', 2, 'PROCESSED', 'SCN-X', 1, '[]', null),
  ('b2', 'a2', 1, 'SHIPPED', 'SCN-A', 1, '[]', null)
) as v(id, store, age, status, sku, quantity, packages, note);

set local role authenticated;
set local request.jwt.claim.sub = 'd7000000-0000-4000-8000-000000000001';
do $$
declare
  v_code text;
begin
  perform public.record_stock_movement('SCN-A', 'receipt', 2, null);
  -- Resi, resi huruf kecil, nomor paket, dan salah satu nomor pesanan membuka paket yang sama.
  foreach v_code in array array['JTSCAN1', ' jtscan1 ', 'SPKG', 'SCN-C2'] loop
    if (select array_agg(external_order_id || ':' || state || ':' || short_quantity order by external_order_id)
        from public.find_packing_package(v_code)) is distinct from array['SCN-C1:waiting:0', 'SCN-C2:waiting:1'] then
      raise exception 'Package is wrong for code %', v_code;
    end if;
  end loop;
  if (select items->0->>'quantity' || buyer_message || package_count from public.find_packing_package('JTSCAN1') limit 1) <> '1Bungkus kado1' then
    raise exception 'Items or buyer note are wrong';
  end if;
  if (select state from public.find_packing_package('JTSCAN3')) <> 'cancelled'
    or (select state from public.find_packing_package('SCN-B1')) <> 'no_items'
    or (select state from public.find_packing_package('SCN-B2')) <> 'not_waiting' then
    raise exception 'Package state is wrong';
  end if;
  if exists (select 1 from public.find_packing_package('TIDAKADA'))
    or exists (select 1 from public.find_packing_package(''))
    or exists (select 1 from public.find_packing_package(null)) then
    raise exception 'Unknown code returned a package';
  end if;

  perform public.mark_label_printed('d7000000-0000-4000-8000-0000000000c1', 'SPKG');
  perform public.pack_order('d7000000-0000-4000-8000-0000000000c1');
  if (select state || (packed_at is not null) from public.find_packing_package('JTSCAN1') where external_order_id = 'SCN-C1') <> 'packedtrue' then
    raise exception 'Packed order is not marked';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'd7000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.find_packing_package('JTSCAN1')) then raise exception 'Seller can scan packages'; end if;
end;
$$;
reset role;
do $$
begin
  if has_function_privilege('anon', 'public.find_packing_package(text)', 'execute') then
    raise exception 'Anonymous users can scan packages';
  end if;
end;
$$;

rollback;
