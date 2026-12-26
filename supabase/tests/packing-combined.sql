begin;

insert into auth.users (id, email) values
  ('d6000000-0000-4000-8000-000000000001', 'combined-admin@fixture.invalid'),
  ('d6000000-0000-4000-8000-000000000003', 'combined-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd6000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'd6000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d6000000-0000-4000-8000-0000000000a1', 'tiktok', 'combined-a', 'Toko A'),
  ('d6000000-0000-4000-8000-0000000000a2', 'tiktok', 'combined-b', 'Toko B');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('CMB-A', 'Kemeja gabung', true);

-- c1 dan c2 satu paket. c3 batal, c4 tanpa paket, dan b1 memakai ID paket sama di toko lain.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
select ('d6000000-0000-4000-8000-0000000000' || v.id)::uuid, ('d6000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'cmb-' || v.id, now() - v.age * interval '1 hour', v.status, now(),
  '[{"sku":"CMB-A","product":"A","quantity":1}]', v.packages::jsonb
from (values
  ('c1', 'a1', 5, 'AWAITING_COLLECTION', '[{"id":"PKG"}]'),
  ('c2', 'a1', 4, 'AWAITING_COLLECTION', '[{"id":"PKG"}]'),
  ('c3', 'a1', 3, 'CANCELLED', '[{"id":"PKG"}]'),
  ('c4', 'a1', 2, 'AWAITING_SHIPMENT', '[]'),
  ('b1', 'a2', 1, 'AWAITING_COLLECTION', '[{"id":"PKG"}]')
) as v(id, store, age, status, packages);

set local role authenticated;
set local request.jwt.claim.sub = 'd6000000-0000-4000-8000-000000000001';
do $$
begin
  if (select array_agg(external_order_id order by n) from (
      select external_order_id, row_number() over () as n from public.get_packing_queue() where external_order_id like 'cmb-%'
    ) q) <> array['cmb-c1', 'cmb-c2', 'cmb-c4', 'cmb-b1'] then
    raise exception 'Packing queue order changed';
  end if;
  if (select combined_orders from public.get_packing_queue() where external_order_id = 'cmb-c1')
      <> '[{"id":"d6000000-0000-4000-8000-0000000000c2","externalOrderId":"cmb-c2","packed":false}]'
    or exists (
      select 1 from public.get_packing_queue()
      where external_order_id in ('cmb-c4', 'cmb-b1') and combined_orders <> '[]'
    ) then
    raise exception 'Combined orders are wrong';
  end if;

  -- Pesanan yang sudah dipacking tetap disebut pada pasangannya.
  perform public.record_stock_movement('CMB-A', 'receipt', 4, null);
  perform public.mark_label_printed('d6000000-0000-4000-8000-0000000000c1', 'PKG');
  perform public.pack_order('d6000000-0000-4000-8000-0000000000c1');
  if not (select (combined_orders->0->>'packed')::boolean from public.get_packing_queue() where external_order_id = 'cmb-c2') then
    raise exception 'Packed partner is not marked';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'd6000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_packing_queue()) then raise exception 'Seller can read the packing queue'; end if;
end;
$$;

rollback;
