begin;

insert into auth.users (id, email) values
  ('c4710000-0000-4000-8000-000000000001', 'catalog-owner@fixture.invalid'),
  ('c4710000-0000-4000-8000-000000000002', 'catalog-guest@fixture.invalid');
update public.profiles set role = 'owner' where id = 'c4710000-0000-4000-8000-000000000001';

select public.connect_marketplace_stores('shopee', 'catalog-fixture', 'fixture-token',
  '[{"external_shop_id":"5432100","display_name":"Catalog A"},{"external_shop_id":"5432101","display_name":"Catalog B"}]');

do $$
declare
  job jsonb;
  store_id uuid := (select id from public.marketplace_stores where external_shop_id = '5432100' and platform = 'shopee');
  completed integer := 0;
begin
  if (select count(*) from wms_private.catalog_sync_jobs where product_id = '') <> 2 then
    raise exception 'Newly linked stores did not enqueue their catalogs';
  end if;
  for i in 1..4 loop
    job := public.claim_catalog_job();
    if job is null then raise exception 'Expected a queued catalog job'; end if;
    if job->>'productId' = '' then
      perform public.enqueue_marketplace_event('shopee', '5432100', 'CATALOG-ORDER', 'CATALOG-LOCK-FIXTURE', null);
      if public.claim_marketplace_event() is not null then raise exception 'Catalog and order workers must not share one token lease'; end if;
      delete from wms_private.marketplace_events where delivery_key = 'CATALOG-LOCK-FIXTURE';
      if not public.complete_catalog_job((job->>'storeId')::uuid, '', (job->>'claimId')::uuid,
        p_discovered_ids => array['9999999999999999999','9999999999999999999']) then
        raise exception 'Catalog listing did not queue its products';
      end if;
    else
      if job->>'productId' <> '9999999999999999999' then raise exception 'Unexpected catalog product'; end if;
      if public.complete_catalog_job((job->>'storeId')::uuid, job->>'productId', gen_random_uuid()) then
        raise exception 'Unowned catalog claim unexpectedly completed';
      end if;
      if public.complete_catalog_job((job->>'storeId')::uuid, job->>'productId', (job->>'claimId')::uuid,
        p_product => '{"display_name":"Kemeja","images":[],"variants":[{"id":"1","sku":"SHIRT-WHITE"},{"id":"2","sku":"SHIRT-NAVY"}]}') then
        completed := completed + 1;
      end if;
    end if;
  end loop;
  if completed <> 2 or (select count(*) from public.marketplace_catalog_products) <> 2 then
    raise exception 'Listings from different stores unexpectedly merged';
  end if;
  if (select variant_count from public.list_marketplace_catalog(store_id, 'shirt-navy')) <> 2 then
    raise exception 'Searching a variant SKU did not return its grouped product';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'c4710000-0000-4000-8000-000000000001';

do $$
declare
  item public.marketplace_catalog_products%rowtype;
begin
  select * into strict item from public.marketplace_catalog_products
    where external_product_id = '9999999999999999999' order by store_id limit 1;
  if public.request_catalog_sync(item.store_id, array[item.id]) <> 1 then
    raise exception 'Owner could not request product refresh';
  end if;
  if public.request_catalog_sync(item.store_id, array[item.id]) <> 0 then
    raise exception 'Duplicate active product refresh was enqueued';
  end if;
  if (select pending from public.catalog_sync_status(item.store_id)) <> 1 then
    raise exception 'Owner did not receive the job status';
  end if;
  if has_function_privilege('authenticated', 'public.claim_catalog_job()', 'execute') then
    raise exception 'Catalog tokens are accessible to browser roles';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'c4710000-0000-4000-8000-000000000002';

do $$
begin
  if exists (select 1 from public.marketplace_catalog_products) then raise exception 'Guest can read the catalog'; end if;
  begin
    perform public.request_catalog_sync(gen_random_uuid());
    raise exception 'Guest can schedule a catalog sync';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
select wms_private.enqueue_daily_catalog();
do $$
begin
  if (select count(*) from wms_private.catalog_sync_jobs where product_id = '' and status = 'pending') <> 2 then
    raise exception 'Nightly scan did not enqueue all linked stores';
  end if;
end;
$$;

insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants)
select s.id, 'page-' || n, 'Produk ' || n, '{}', jsonb_build_array(jsonb_build_object('sku','PAGE-TEST-' || n))
from public.marketplace_stores s cross join generate_series(1, 41) n
where s.id = (select store_id from public.marketplace_catalog_products order by store_id limit 1);
insert into public.master_products (sku, display_name, process_in_warehouse)
values ('SHIRT-WHITE','Paket',true), ('SHIRT-NAVY','Satuan',true), ('SHIRT-RED','Komponen',true);
insert into public.product_components (bundle_sku, component_sku, quantity)
values ('SHIRT-WHITE','SHIRT-RED',1);
update public.marketplace_catalog_products set source_status = 'NORMAL' where external_product_id like 'page-%';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('c4710000-0000-4000-8000-000000000099', 'tiktok', 'catalog-tiktok', 'TikTok');
insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants, source_status)
select 'c4710000-0000-4000-8000-000000000099', n::text, 'Tes', '{}', '[]', status
from unnest(array['ACTIVATE','PENDING','FAILED','FREEZE','PLATFORM_DEACTIVATED','SELLER_DEACTIVATED','DRAFT','DELETED',null]) with ordinality as v(status,n);
set local role authenticated;
set local request.jwt.claim.sub = 'c4710000-0000-4000-8000-000000000001';
do $$
declare
  shop uuid := (select store_id from public.marketplace_catalog_products order by store_id limit 1);
begin
  if (public.get_catalog_page(shop, 'shirt-navy', 'all', 0)->'rows'->0->>'bundle_count')::integer is distinct from 1
    or (select count(*) from public.get_catalog_variant_status(
      (select id from public.marketplace_catalog_products where store_id = shop and display_name = 'Kemeja')
    ) where is_bundle and sku = 'SHIRT-WHITE') <> 1 then
    raise exception 'Badge paket per produk atau varian salah';
  end if;
  if public.get_catalog_page(shop, 'page-test-', 'live', 40)->'counts' <> '{"live":41}'::jsonb
    or jsonb_array_length(public.get_catalog_page(shop, 'page-test-', 'live', 40)->'rows') <> 1
    or jsonb_array_length(public.get_catalog_page(shop, 'page-test-', 'action', 0)->'rows') <> 0
    or public.get_catalog_page('c4710000-0000-4000-8000-000000000099', '', 'all', 0)->'counts'
      <> '{"live":1,"review":1,"action":3,"inactive":1,"draft":1,"deleted":1,"unknown":1}'::jsonb then
    raise exception 'Filter status katalog salah';
  end if;
  if (select count(*) from public.list_marketplace_catalog(shop, 'page-test-', 40)) <> 1
    or (select total_count from public.list_marketplace_catalog(shop, 'page-test-', 40)) <> 41
    or (select min(total_count) from public.list_marketplace_catalog(shop, 'page-test-', 0)) <> 41 then
    raise exception 'Jumlah katalog per filter atau halaman salah';
  end if;
end;
$$;
rollback;
