begin;

insert into auth.users (id, email) values
  ('da000000-0000-4000-8000-000000000001', 'sret-admin@fixture.invalid'),
  ('da000000-0000-4000-8000-000000000002', 'sret-seller-a@fixture.invalid'),
  ('da000000-0000-4000-8000-000000000003', 'sret-seller-b@fixture.invalid'),
  ('da000000-0000-4000-8000-000000000004', 'sret-guest@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'da000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id in ('da000000-0000-4000-8000-000000000002', 'da000000-0000-4000-8000-000000000003');

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('da000000-0000-4000-8000-0000000000a1', 'tiktok', 'sret-a', 'Toko A'),
  ('da000000-0000-4000-8000-0000000000a2', 'shopee', 'sret-b', 'Toko B');
insert into public.store_sellers (store_id, seller_id) values
  ('da000000-0000-4000-8000-0000000000a1', 'da000000-0000-4000-8000-000000000002'),
  ('da000000-0000-4000-8000-0000000000a2', 'da000000-0000-4000-8000-000000000003');
insert into wms_private.marketplace_authorizations (id, platform, external_account_id, encrypted_tokens) values
  ('da000000-0000-4000-8000-0000000000b1', 'tiktok', 'sret-a', 'fixture'),
  ('da000000-0000-4000-8000-0000000000b2', 'shopee', 'sret-b', 'fixture');
insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher) values
  ('da000000-0000-4000-8000-0000000000a1', 'da000000-0000-4000-8000-0000000000b1', 'cipher'),
  ('da000000-0000-4000-8000-0000000000a2', 'da000000-0000-4000-8000-0000000000b2', null);
insert into wms_private.return_sync_jobs (store_id, status, last_error) values
  ('da000000-0000-4000-8000-0000000000a1', 'failed', 'provider_rejected')
  on conflict (store_id) do update set status = excluded.status, last_error = excluded.last_error;

insert into public.master_products (sku, display_name, process_in_warehouse) values ('SRET-JAS', 'Jas', true);
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
select ('da000000-0000-4000-8000-0000000000' || v.id)::uuid, ('da000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'SRET-' || upper(v.id), now() - interval '30 days', 'COMPLETED', now() - interval '3 days',
  '[{"sku": "SRET-JAS", "product": "Jas", "quantity": 1}]', '[]'
from (values ('c1', 'a1'), ('c2', 'a1'), ('c3', 'a1'), ('c4', 'a1'), ('c5', 'a2')) as v(id, store);

-- A: di jalan, hilang, menunggu dikirim, dan sudah diterima. B: di jalan.
insert into public.marketplace_returns (id, store_id, external_return_id, external_order_id, source_status, needs_goods, with_courier,
  tracking_number, items, requested_at, source_updated_at, stage, stage_since, shipped_at)
select ('da000000-0000-4000-8000-0000000000' || v.id)::uuid, ('da000000-0000-4000-8000-0000000000' || v.store)::uuid,
  'SR-' || upper(v.id), 'SRET-' || v.order_id, 'FIXTURE', true, false, 'BALIK' || upper(v.id),
  '[{"sku": "SRET-JAS", "product": "Jas", "quantity": 1}]', now() - interval '4 days', now() - interval '3 days',
  v.stage, now() - interval '3 days', case when v.stage <> 'request' then now() - interval '3 days' end
from (values ('d1', 'a1', 'C1', 'transit'), ('d2', 'a1', 'C2', 'lost'), ('d3', 'a1', 'C3', 'request'),
  ('d4', 'a1', 'C4', 'transit'), ('d5', 'a2', 'C5', 'transit')) as v(id, store, order_id, stage);

create function pg_temp.counts() returns text language sql as $$
  select missing || ',' || transit || ',' || request || ',' || closed from public.get_seller_return_counts();
$$;
create function pg_temp.sign_in(p_suffix text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'da000000-0000-4000-8000-00000000000' || p_suffix, true);
$$;

set local role authenticated;
do $$
declare
  c4 constant uuid := 'da000000-0000-4000-8000-0000000000c4';
  v_id uuid;
begin
  -- Gudang menerima satu paket, membatalkan satu salah catat, dan menutup kasus yang hilang.
  perform pg_temp.sign_in('1');
  v_id := public.receive_order_return(c4, 'customer_return', '[{"key":"sku:SRET-JAS","good":1,"repair":0,"damaged":0}]');
  perform public.cancel_order_return(v_id);
  perform public.receive_order_return(c4, 'customer_return', '[{"key":"sku:SRET-JAS","good":0,"repair":0,"damaged":1,"note":"Sobek di lengan"}]');
  -- Fungsi seller tidak dipakai gudang.
  if pg_temp.counts() <> '0,0,0,0' or exists (select 1 from public.get_seller_received_returns()) then
    raise exception 'Warehouse reads seller functions';
  end if;

  perform pg_temp.sign_in('2');
  if pg_temp.counts() <> '1,1,1,0' then raise exception 'Seller counts are wrong: %', pg_temp.counts(); end if;
  if (select string_agg(external_return_id, ',') from public.get_seller_return_cases('transit')) <> 'SR-D1'
    or (select external_return_id || problem from public.get_seller_return_cases('missing')) <> 'SR-D2lost'
    or (select external_return_id from public.get_seller_return_cases('request')) <> 'SR-D3' then
    raise exception 'Seller cases are wrong';
  end if;
  if exists (select 1 from public.get_seller_return_cases('received')) or exists (select 1 from public.get_seller_return_cases(null))
    or exists (select 1 from public.get_seller_return_cases('transit', 1)) then raise exception 'Bucket or paging is wrong'; end if;
  -- Hanya penerimaan yang berlaku, lengkap dengan kondisi dan catatannya.
  if (select count(*) from public.get_seller_received_returns()) <> 1
    or (select external_order_id || (items->0->>'damaged') || (items->0->>'note') from public.get_seller_received_returns()) <> 'SRET-C41Sobek di lengan' then
    raise exception 'Received returns are wrong';
  end if;
  if (select string_agg(store_name || failed, ',') from public.get_seller_return_sync_status()) <> 'Toko Atrue' then
    raise exception 'Seller sync status is wrong';
  end if;
  -- Pantauan dan aksi gudang tetap tertutup.
  if exists (select 1 from public.get_return_cases('transit')) or exists (select 1 from public.get_order_returns()) then
    raise exception 'Seller can read warehouse returns';
  end if;
  begin
    perform public.close_return_case('da000000-0000-4000-8000-0000000000d2', null, 'coba');
    raise exception 'Seller closed a case';
  exception when insufficient_privilege then null;
  end;

  perform pg_temp.sign_in('1');
  perform public.close_return_case('da000000-0000-4000-8000-0000000000d2', null, 'Ganti rugi dibayar');
  perform pg_temp.sign_in('2');
  if pg_temp.counts() <> '0,1,1,1' or (select closure_note from public.get_seller_return_cases('closed')) <> 'Ganti rugi dibayar' then
    raise exception 'Closed case is not visible';
  end if;

  perform pg_temp.sign_in('3');
  if pg_temp.counts() <> '0,1,0,0' or (select external_return_id from public.get_seller_return_cases('transit')) <> 'SR-D5'
    or exists (select 1 from public.get_seller_received_returns())
    or (select string_agg(store_name, ',') from public.get_seller_return_sync_status()) <> 'Toko B' then
    raise exception 'Seller B reads another store';
  end if;

  perform pg_temp.sign_in('4');
  if pg_temp.counts() <> '0,0,0,0' or exists (select 1 from public.get_seller_received_returns())
    or exists (select 1 from public.get_seller_return_sync_status()) then raise exception 'Guest reads returns'; end if;
end;
$$;
reset role;

-- Akun yang bukan seller lagi kehilangan akses walau tautan tokonya tertinggal.
update public.profiles set role = 'guest' where id = 'da000000-0000-4000-8000-000000000003';
set local role authenticated;
do $$
begin
  perform pg_temp.sign_in('3');
  if pg_temp.counts() <> '0,0,0,0' then raise exception 'Former seller reads returns'; end if;
end;
$$;
reset role;

do $$
begin
  if has_function_privilege('anon', 'public.get_seller_return_counts()', 'execute')
    or has_function_privilege('anon', 'public.get_seller_return_cases(text, integer)', 'execute')
    or has_function_privilege('anon', 'public.get_seller_received_returns(integer)', 'execute')
    or has_function_privilege('anon', 'public.get_seller_return_sync_status()', 'execute')
    or has_function_privilege('authenticated', 'wms_private.owns_store(uuid)', 'execute') then
    raise exception 'Seller return privileges are too open';
  end if;
end;
$$;

rollback;
