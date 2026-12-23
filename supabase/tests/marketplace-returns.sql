begin;

insert into auth.users (id, email) values
  ('d9000000-0000-4000-8000-000000000001', 'mret-admin@fixture.invalid'),
  ('d9000000-0000-4000-8000-000000000002', 'mret-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'd9000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'd9000000-0000-4000-8000-000000000002';

-- Hanya toko fixture yang boleh diklaim.
delete from wms_private.return_sync_jobs;
update wms_private.marketplace_events set status = 'completed', claim_id = null, lease_until = null where status in ('pending', 'processing');
update wms_private.catalog_sync_jobs set status = 'completed', claim_id = null, lease_until = null where status in ('pending', 'processing');
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('d9000000-0000-4000-8000-0000000000a1', 'shopee', 'mret-s', 'Toko Shopee'),
  ('d9000000-0000-4000-8000-0000000000a2', 'tiktok', 'mret-t', 'Toko TikTok');
insert into wms_private.marketplace_authorizations (id, platform, external_account_id, encrypted_tokens) values
  ('d9000000-0000-4000-8000-0000000000b1', 'shopee', 'mret-s', 'fixture'),
  ('d9000000-0000-4000-8000-0000000000b2', 'tiktok', 'mret-t', 'fixture');
insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher) values
  ('d9000000-0000-4000-8000-0000000000a1', 'd9000000-0000-4000-8000-0000000000b1', null),
  ('d9000000-0000-4000-8000-0000000000a2', 'd9000000-0000-4000-8000-0000000000b2', 'cipher');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('MRET-JAS', 'Jas', true);
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
select ('d9000000-0000-4000-8000-0000000000' || v.id)::uuid, ('d9000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'MRET-' || upper(v.id), now() - interval '30 days', v.status, now() - v.age * interval '1 day',
  jsonb_build_array(jsonb_build_object('sku', 'MRET-JAS', 'product', 'Jas', 'quantity', v.quantity)),
  jsonb_build_array(jsonb_build_object('id', 'MPKG-' || v.id, 'trackingNumber', 'KIRIM' || upper(v.id)))
from (values
  ('c1', 'a1', 'TO_RETURN', 2, 3), ('c2', 'a1', 'COMPLETED', 2, 3), ('c3', 'a2', 'COMPLETED', 2, 3),
  ('c4', 'a1', 'CANCELLED', 1, 20), ('c5', 'a1', 'CANCELLED', 1, 3), ('c6', 'a1', 'CANCELLED', 1, 3)
) as v(id, store, status, quantity, age);
-- c4 dan c5 dipacking lalu batal. c6 batal tanpa pernah dipacking.
insert into public.order_packings (order_id, packed_by)
select id, 'd9000000-0000-4000-8000-000000000001' from public.orders where external_order_id in ('MRET-C4', 'MRET-C5');
insert into public.stock_levels (sku, on_hand) values ('MRET-JAS', 0);
insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
select 'MRET-JAS', 'pack', -1, 0, 'd9000000-0000-4000-8000-000000000001', id from public.orders where external_order_id in ('MRET-C4', 'MRET-C5');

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
create function pg_temp.entry(p_id text, p_order text, p_status text, p_quantity integer, p_age integer, p_more jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'orderId', p_order, 'status', p_status, 'needsGoods', true, 'withCourier', false,
    'viaMarketplace', false, 'trackingNumber', null, 'carrier', null, 'reason', 'CHANGE_MIND',
    'items', jsonb_build_array(jsonb_build_object('product', 'Jas', 'sku', 'MRET-JAS', 'quantity', p_quantity)),
    'requestedAt', now() - (p_age + 1) * interval '1 day', 'updatedAt', now() - p_age * interval '1 day', 'respondBy', null) || p_more;
$$;
create function pg_temp.buckets() returns text language sql as $$
  select string_agg(coalesce(external_return_id, external_order_id) || '=' || bucket || coalesce(':' || problem, ''), ' ' order by coalesce(external_return_id, external_order_id))
  from wms_private.return_cases() where store_id in ('d9000000-0000-4000-8000-0000000000a1', 'd9000000-0000-4000-8000-0000000000a2');
$$;

do $$
declare
  job jsonb;
  v_text text;
begin
  -- Pembacaan status mengikuti dokumentasi. Nilai asing tidak pernah dianggap sampai atau hilang.
  select string_agg(wms_private.return_stage(v.p::public.marketplace_platform, v.s, v.goods, v.courier, v.via, v.l), ',' order by v.n) into v_text
  from (values
    (1, 'shopee', 'ACCEPTED', true, false, false, null), (2, 'shopee', 'ACCEPTED', true, false, false, 'LOGISTICS_PICKUP_DONE'),
    (3, 'shopee', 'CANCELLED', true, false, false, 'LOGISTICS_PICKUP_DONE'), (4, 'shopee', 'ACCEPTED', true, false, false, 'LOGISTICS_DELIVERY_DONE'),
    (5, 'shopee', 'ACCEPTED', true, false, true, 'LOGISTICS_DELIVERY_DONE'), (6, 'shopee', 'CLOSED', true, false, false, 'LOGISTICS_LOST'),
    (7, 'shopee', 'CANCELLED', true, false, false, null), (8, 'shopee', 'ACCEPTED', true, true, false, 'STATUS_BARU'),
    (9, 'shopee', 'ACCEPTED', false, false, false, null), (10, 'shopee', 'ACCEPTED', true, false, false, 'STATUS_BARU'),
    (11, 'tiktok', 'AWAITING_BUYER_SHIP', true, false, false, null), (12, 'tiktok', 'BUYER_SHIPPED_ITEM', true, false, false, null),
    (13, 'tiktok', 'RETURN_OR_REFUND_REQUEST_COMPLETE', true, false, false, null), (14, 'tiktok', 'RETURN_OR_REFUND_REQUEST_CANCEL', true, false, false, null),
    (15, 'tiktok', 'STATUS_BARU', true, false, false, null)
  ) as v(n, p, s, goods, courier, via, l);
  if v_text <> 'request,transit,transit,delivered,transit,lost,closed,transit,no_goods,request,request,transit,refunded,closed,request' then
    raise exception 'Return stages are wrong: %', v_text;
  end if;

  -- Shopee tidak dipanggil selama belum dinyalakan.
  update wms_private.return_sync_platforms set enabled = platform = 'tiktok';
  job := public.claim_return_sync_job();
  if job->>'storeId' <> 'd9000000-0000-4000-8000-0000000000a2' or job->>'phase' <> 'list' then raise exception 'Wrong return job: %', job; end if;
  if (job->>'windowTo')::timestamptz - (job->>'windowFrom')::timestamptz > interval '15 days' then raise exception 'Window is too long'; end if;
  -- Slotnya dipakai bersama.
  if public.claim_return_sync_job() is not null or public.claim_marketplace_event() is not null
    or public.claim_order_pull_job() is not null or public.claim_catalog_job() is not null then raise exception 'Two syncs share one token'; end if;
  if public.complete_return_sync_page((job->>'storeId')::uuid, gen_random_uuid(), '[]', null) then raise exception 'Foreign claim was accepted'; end if;

  -- Dua retur pada satu pesanan, satu refund tanpa barang, dan satu pesanan yang belum ada di WMS.
  perform public.complete_return_sync_page((job->>'storeId')::uuid, (job->>'claimId')::uuid, jsonb_build_array(
    pg_temp.entry('T1', 'MRET-C3', 'BUYER_SHIPPED_ITEM', 1, 3, '{"trackingNumber": "BALIKT1"}'),
    pg_temp.entry('T2', 'MRET-C3', 'BUYER_SHIPPED_ITEM', 1, 20, '{"trackingNumber": "BALIKT2"}'),
    pg_temp.entry('T3', 'MRET-C3', 'RETURN_OR_REFUND_REQUEST_COMPLETE', 1, 3, '{"needsGoods": false}'),
    pg_temp.entry('T4', 'MRET-LAMA', 'AWAITING_BUYER_SHIP', 1, 1)
  ), 'next');
  if (select count(*) from wms_private.marketplace_events where external_order_id = 'MRET-LAMA' and status = 'pending') <> 1 then
    raise exception 'Unknown order was not queued';
  end if;
  -- Pesanan baru didahulukan, lalu halaman berikutnya dilanjutkan.
  if public.claim_return_sync_job() is not null then raise exception 'Returns ran before pending orders'; end if;
  update wms_private.marketplace_events set status = 'completed' where external_order_id = 'MRET-LAMA';
  job := public.claim_return_sync_job();
  if job->>'cursor' <> 'next' then raise exception 'Page was not continued'; end if;
  perform pg_temp.fails(format('select public.complete_return_sync_page(%L, %L, %L, %L)', job->>'storeId', job->>'claimId', '[]', 'next'), 'did not advance');
  perform public.complete_return_sync_page((job->>'storeId')::uuid, (job->>'claimId')::uuid, '[]', null);
  -- 45 hari terakhir dibaca dalam beberapa rentang, lalu menunggu satu jam.
  for i in 1..5 loop
    job := public.claim_return_sync_job();
    exit when job is null;
    if job->>'phase' <> 'list' then raise exception 'TikTok has no tracking step'; end if;
    perform public.complete_return_sync_page((job->>'storeId')::uuid, (job->>'claimId')::uuid, '[]', null);
  end loop;
  if job is not null or (select available_at < now() + interval '59 minutes' or status <> 'completed' from wms_private.return_sync_jobs
    where store_id = 'd9000000-0000-4000-8000-0000000000a2') then raise exception 'Return sync did not settle'; end if;

  -- Shopee: daftar dulu, lalu posisi paket.
  update wms_private.return_sync_platforms set enabled = true;
  update wms_private.return_sync_jobs set synced_until = now() where store_id = 'd9000000-0000-4000-8000-0000000000a1';
  job := public.claim_return_sync_job();
  perform public.complete_return_sync_page((job->>'storeId')::uuid, (job->>'claimId')::uuid, jsonb_build_array(
    pg_temp.entry('S1', 'MRET-C1', 'ACCEPTED', 2, 6), pg_temp.entry('S2', 'MRET-C2', 'ACCEPTED', 2, 6)), null);
  if pg_temp.buckets() not like '%S1=request S2=request%' then raise exception 'Shopee returns are wrong: %', pg_temp.buckets(); end if;
  job := public.claim_return_sync_job();
  if job->>'phase' <> 'track' or job->'returnIds' <> '["S1", "S2"]' and job->'returnIds' <> '["S2", "S1"]' then raise exception 'Tracking step is wrong: %', job; end if;
  perform public.complete_return_tracking((job->>'storeId')::uuid, (job->>'claimId')::uuid, jsonb_build_array(
    jsonb_build_object('id', 'S1', 'logisticsStatus', 'LOGISTICS_DELIVERY_DONE', 'updatedAt', now() - interval '2 days', 'trackingNumber', 'BALIKS1'),
    jsonb_build_object('id', 'S2', 'logisticsStatus', 'LOGISTICS_PICKUP_DONE', 'updatedAt', now() - interval '2 days', 'trackingNumber', 'BALIKS2')));
  -- Data yang datang lagi tanpa resi tidak menghapus resi dan posisi paket.
  update wms_private.return_sync_jobs set status = 'processing', phase = 'list', claim_id = 'd9000000-0000-4000-8000-0000000000f1', lease_until = now() + interval '1 minute'
    where store_id = 'd9000000-0000-4000-8000-0000000000a1';
  perform public.complete_return_sync_page('d9000000-0000-4000-8000-0000000000a1', 'd9000000-0000-4000-8000-0000000000f1',
    jsonb_build_array(pg_temp.entry('S1', 'MRET-C1', 'ACCEPTED', 2, 5)), null);
  if (select tracking_number || stage from public.marketplace_returns where external_return_id = 'S1') <> 'BALIKS1delivered' then raise exception 'Tracking was lost'; end if;
end;
$$;

do $$
begin
  -- Sampai menurut kurir tetapi belum discan, 20 hari di jalan, serta batal sesudah packing.
  if pg_temp.buckets() <> 'MRET-C4=missing:overdue MRET-C5=transit S1=missing:not_scanned S2=transit T1=transit T2=missing:overdue T4=request' then
    raise exception 'Return cases are wrong: %', pg_temp.buckets();
  end if;
  update public.marketplace_returns set respond_by = now() + interval '1 day' where external_return_id = 'S2';
  if pg_temp.buckets() not like '%S2=missing:deadline%' then raise exception 'Deadline is not watched'; end if;
  update public.marketplace_returns set respond_by = null, stage = 'lost' where external_return_id = 'S2';
  if pg_temp.buckets() not like '%S2=missing:lost%' then raise exception 'Lost parcel is not watched'; end if;
  update public.marketplace_returns set stage = 'transit' where external_return_id = 'S2';
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'd9000000-0000-4000-8000-000000000001';
do $$
declare
  c1 constant uuid := 'd9000000-0000-4000-8000-0000000000c1';
  c3 constant uuid := 'd9000000-0000-4000-8000-0000000000c3';
  v_t1 uuid;
  v_id uuid;
  one constant jsonb := '[{"key":"sku:MRET-JAS","good":1,"repair":0,"damaged":0}]';
begin
  if (select missing || ',' || transit || ',' || request from public.get_return_case_counts()) <> '3,3,1' then
    raise exception 'Counts are wrong: %', (select c::text from public.get_return_case_counts() c);
  end if;
  if (select external_return_id from public.get_return_cases('missing') limit 1) is distinct from 'T2'
    and (select external_order_id from public.get_return_cases('missing') limit 1) is distinct from 'MRET-C4' then raise exception 'Oldest case is not first'; end if;

  -- Resi retur membuka pesanannya. Batal tanpa packing tetap ditolak.
  if (select external_order_id || state || (marketplace_returns->0->>'matched') from public.find_return_orders(' baliks1 ')) is distinct from 'MRET-C1opentrue' then
    raise exception 'Return tracking number was not found';
  end if;
  if (select state from public.find_return_orders('MRET-C6')) <> 'not_shipped' then raise exception 'Unsent order can be returned'; end if;

  -- Satu dari dua barang sampai: kekurangannya tetap dipantau.
  perform public.receive_order_return(c1, 'customer_return', one);
  if (select problem || short_quantity from public.get_return_cases('missing') where external_return_id = 'S1') is distinct from 'short1' then raise exception 'Shortage is not watched'; end if;
  v_id := public.receive_order_return(c1, 'customer_return', one);
  if exists (select 1 from public.get_return_cases('missing') where external_return_id = 'S1') then raise exception 'Complete return is still open'; end if;
  perform public.cancel_order_return(v_id);
  if not exists (select 1 from public.get_return_cases('missing') where external_return_id = 'S1') then raise exception 'Cancelled receipt closed the case'; end if;

  -- Dua retur pada satu pesanan: yang satu diterima, yang lain tetap dicari.
  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L)', c3, 'customer_return', one), 'Choose');
  select (r->>'id')::uuid into v_t1 from public.find_return_orders('BALIKT1') f, jsonb_array_elements(f.marketplace_returns) r where (r->>'matched')::boolean;
  perform pg_temp.fails(format('select public.receive_order_return(%L, %L, %L, %L)', c1, 'customer_return', one, v_t1), 'not found');
  perform public.receive_order_return(c3, 'customer_return', one, v_t1);
  if exists (select 1 from public.get_return_cases('transit') where external_return_id = 'T1')
    or not exists (select 1 from public.get_return_cases('missing') where external_return_id = 'T2') then raise exception 'Second return was hidden'; end if;

  -- Kasus ditutup dengan catatan, bisa dibuka lagi, dan terbuka sendiri bila barangnya sampai.
  select marketplace_return_id into v_id from public.get_return_cases('missing') where external_return_id = 'T2';
  perform pg_temp.fails(format('select public.close_return_case(%L, null, %L)', v_id, ' x '), 'note');
  perform pg_temp.fails(format('select public.close_return_case(null, %L, %L)', c1, 'tidak ada'), 'not found');
  perform public.close_return_case(v_id, null, 'Ganti rugi dibayar');
  if (select closure_note from public.get_return_cases('closed') where external_return_id = 'T2') is distinct from 'Ganti rugi dibayar' then raise exception 'Case is not closed'; end if;
  perform public.reopen_return_case(v_id, null);
  if exists (select 1 from public.get_return_cases('closed')) then raise exception 'Case is not reopened'; end if;
  perform public.close_return_case(v_id, null, 'Ganti rugi dibayar');
  perform public.receive_order_return(c3, 'customer_return', one);
  if exists (select 1 from public.get_return_cases('closed')) or exists (select 1 from public.get_return_cases('missing') where external_return_id = 'T2') then
    raise exception 'Arrived parcel is still a case';
  end if;
  -- Kasus tanpa data retur ditutup lewat pesanannya.
  perform public.close_return_case(null, 'd9000000-0000-4000-8000-0000000000c4', 'Diganti kurir');
  if (select external_order_id from public.get_return_cases('closed')) is distinct from 'MRET-C4' then raise exception 'Order case is not closed'; end if;
  if (select count(*) from public.get_return_sync_status() where store_name like 'Toko %' and last_success_at is not null and last_error is null) <> 2 then raise exception 'Sync status is wrong'; end if;
end;
$$;
set local request.jwt.claim.sub = 'd9000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.get_return_cases('missing')) or (select missing + transit from public.get_return_case_counts()) > 0
    or exists (select 1 from public.get_return_sync_status()) or exists (select 1 from public.find_return_orders('BALIKS1')) then
    raise exception 'Seller can read return cases';
  end if;
  perform pg_temp.fails('select public.close_return_case(gen_random_uuid(), null, ''coba'')', 'access');
  perform pg_temp.fails('select public.reopen_return_case(gen_random_uuid(), null)', 'access');
end;
$$;
reset role;

do $$
declare
  job jsonb;
begin
  -- Barang diterima sebelum data returnya masuk: tautannya menyusul.
  delete from public.marketplace_returns where external_return_id = 'S2';
  perform set_config('request.jwt.claim.sub', 'd9000000-0000-4000-8000-000000000001', true);
  perform public.receive_order_return('d9000000-0000-4000-8000-0000000000c2', 'customer_return', '[{"key":"sku:MRET-JAS","good":2,"repair":0,"damaged":0}]');
  update wms_private.return_sync_jobs set available_at = now() where store_id = 'd9000000-0000-4000-8000-0000000000a1';
  job := public.claim_return_sync_job();
  perform public.complete_return_sync_page((job->>'storeId')::uuid, (job->>'claimId')::uuid,
    jsonb_build_array(pg_temp.entry('S2', 'MRET-C2', 'ACCEPTED', 2, 2)), null);
  if pg_temp.buckets() not like '%S2=received%' then raise exception 'Earlier receipt was not linked: %', pg_temp.buckets(); end if;

  -- Gagal enam kali, lalu dicoba lagi setelah jeda dan alasannya tetap terbaca.
  for i in 1..6 loop
    update wms_private.return_sync_jobs set available_at = now() - interval '1 second' where store_id = 'd9000000-0000-4000-8000-0000000000a2';
    update wms_private.return_sync_jobs set available_at = now() + interval '1 day', status = 'completed', claim_id = null, lease_until = null where store_id = 'd9000000-0000-4000-8000-0000000000a1';
    job := public.claim_return_sync_job();
    perform public.fail_return_sync_job((job->>'storeId')::uuid, (job->>'claimId')::uuid, 'provider_rejected');
  end loop;
  if (select status || last_error || (available_at > now() + interval '5 hours') from wms_private.return_sync_jobs
    where store_id = 'd9000000-0000-4000-8000-0000000000a2') <> 'failedprovider_rejectedtrue' then raise exception 'Failure is not recorded'; end if;

  if has_function_privilege('authenticated', 'public.claim_return_sync_job()', 'execute')
    or has_function_privilege('authenticated', 'public.complete_return_sync_page(uuid, uuid, jsonb, text)', 'execute')
    or has_function_privilege('authenticated', 'public.complete_return_tracking(uuid, uuid, jsonb)', 'execute')
    or has_function_privilege('anon', 'public.get_return_cases(text, integer)', 'execute')
    or has_table_privilege('authenticated', 'public.marketplace_returns', 'select')
    or has_table_privilege('authenticated', 'public.return_case_closures', 'select') then
    raise exception 'Return privileges are too open';
  end if;
end;
$$;

rollback;
