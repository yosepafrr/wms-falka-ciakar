begin;

insert into auth.users (id, email) values
  ('d8000000-0000-4000-8000-000000000001', 'sku-owner@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000002', 'sku-admin@fixture.invalid'),
  ('d8000000-0000-4000-8000-000000000003', 'sku-seller@fixture.invalid');
update public.profiles set role = 'owner' where id = 'd8000000-0000-4000-8000-000000000001';
update public.profiles set role = 'warehouse_admin' where id = 'd8000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id = 'd8000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d8000000-0000-4000-8000-0000000000a1', 'shopee', 'sku-a', 'Toko A'),
  ('d8000000-0000-4000-8000-0000000000a2', 'tiktok', 'sku-b', 'Toko B');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('sku-pth-xs', 'Kemeja', true), ('sku-off', 'Nonaktif', false);
insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants) values
  ('d8000000-0000-4000-8000-0000000000a1', '1', 'Kemeja A', '{}', '[
    {"id":"1","name":"XS","sku":" sku-pth-xs "}, {"id":"2","name":"S","sku":"SKU PTH XS"},
    {"id":"3","name":"M","sku":"lain-m"}, {"id":"4","name":"L","sku":"  "}, {"id":"5","name":"XL","sku":null},
    {"id":"6","name":"XXL","sku":"---"}]'),
  ('d8000000-0000-4000-8000-0000000000a1', '2', 'Semua cocok', '{}', '[{"id":"1","name":null,"sku":"sku-off"}]'),
  ('d8000000-0000-4000-8000-0000000000a2', '3', 'Kemeja B', '{}', '[{"id":"1","name":"XS","sku":"SKU-PTH-XS"}]');

set local role authenticated;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000001';
do $$
declare
  v_store uuid := 'd8000000-0000-4000-8000-0000000000a1';
begin
  if (select string_agg((v->>'id') || (v->>'reason') || coalesce(v->>'suggestedSku', ''), ',' order by n)
      from public.list_unmatched_skus(v_store) r, jsonb_array_elements(r.variants) with ordinality as e(v, n))
      is distinct from '2similarsku-pth-xs,3unknown,4empty,5empty,6unknown' then
    raise exception 'Unmatched variants are wrong';
  end if;
  if (select count(*) || ':' || min(total_variants) from public.list_unmatched_skus()) <> '2:6'
    or (select count(*) || ':' || min(total_variants) from public.list_unmatched_skus(null, 'similar')) <> '2:2'
    or (select jsonb_array_length(variants) from public.list_unmatched_skus(v_store, 'empty')) <> 2
    or exists (select 1 from public.list_unmatched_skus(null, null, 2)) then
    raise exception 'Filters or totals are wrong';
  end if;
end;
$$;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select 1 from public.list_unmatched_skus()) then raise exception 'Warehouse admin can read the catalog'; end if;
end; $$;
set local request.jwt.claim.sub = 'd8000000-0000-4000-8000-000000000003';
do $$ begin
  if exists (select 1 from public.list_unmatched_skus()) then raise exception 'Seller can read the catalog'; end if;
end; $$;
reset role;
do $$ begin
  if has_function_privilege('anon', 'public.list_unmatched_skus(uuid,text,integer)', 'execute') then
    raise exception 'Anonymous users can list SKUs';
  end if;
end; $$;

rollback;
