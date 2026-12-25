begin;

insert into auth.users (id, email) values
  ('dc000000-0000-4000-8000-000000000001', 'creq-admin@fixture.invalid'),
  ('dc000000-0000-4000-8000-000000000002', 'creq-hanca@fixture.invalid'),
  ('dc000000-0000-4000-8000-000000000003', 'creq-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'dc000000-0000-4000-8000-000000000001';
update public.profiles set role = 'pic_hanca' where id = 'dc000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id = 'dc000000-0000-4000-8000-000000000003';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('dc000000-0000-4000-8000-0000000000a1', 'tiktok', 'creq-a', 'Toko A');
insert into wms_private.marketplace_authorizations (id, platform, external_account_id, encrypted_tokens) values
  ('dc000000-0000-4000-8000-0000000000c1', 'tiktok', 'creq-a', 'sealed');
insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher) values
  ('dc000000-0000-4000-8000-0000000000a1', 'dc000000-0000-4000-8000-0000000000c1', 'cipher');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('CRQ-A', 'Kemeja', true);

-- Menyimpan satu hasil ambil pesanan seperti yang dilakukan worker.
create function pg_temp.sync(p_order text, p_status text, p_details jsonb) returns void language plpgsql as $$
declare v_event uuid := gen_random_uuid(); v_claim uuid := gen_random_uuid();
begin
  insert into wms_private.marketplace_events (id, store_id, delivery_key, external_order_id, status, claim_id, lease_until)
    values (v_event, 'dc000000-0000-4000-8000-0000000000a1', v_event::text, p_order, 'processing', v_claim, now() + interval '1 minute');
  if not public.complete_marketplace_event(v_event, v_claim, p_status, now() - interval '1 day', now(),
    '[{"sku":"CRQ-A","product":"Kemeja","quantity":1}]', p_details) then raise exception 'Sync failed'; end if;
end;
$$;
create function pg_temp.asked() returns text language sql as $$
  select string_agg(external_order_id || ':' || cancel_requested, ',' order by external_order_id)
  from public.get_order_list('all') where external_order_id like 'creq-%';
$$;
create function pg_temp.id_of(p text) returns uuid language sql security definer as $$ select id from public.orders where external_order_id = p; $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.sync('creq-1', 'AWAITING_SHIPMENT', jsonb_build_object('cancelRequested', true, 'shipBy', now() + interval '5 hours', 'packages', '[{"id":"CREQPKG"}]'::jsonb));
select pg_temp.sync('creq-2', 'AWAITING_SHIPMENT', jsonb_build_object('cancelRequested', false, 'shipBy', now() + interval '5 hours', 'packages', '[{"id":"CREQPKG"}]'::jsonb));
select pg_temp.sync('creq-3', 'CANCELLED', '{"cancelRequested":true}');
-- Worker lama tidak menghapus penanda.
select pg_temp.sync('creq-1', 'AWAITING_SHIPMENT', jsonb_build_object('shipBy', now() + interval '5 hours', 'packages', '[{"id":"CREQPKG"}]'::jsonb));

update public.orders set source_status = 'AWAITING_COLLECTION' where external_order_id in ('creq-1', 'creq-2');
set local role authenticated;
set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000001';
do $$
begin
  -- Penanda hanya di pesanan yang diminta, walau satu paket. Pesanan yang sudah batal tidak ditandai.
  if pg_temp.asked() is distinct from 'creq-1:true,creq-2:false,creq-3:false' then raise exception 'List flags are wrong: %', pg_temp.asked(); end if;
  if (select array_agg(external_order_id) from public.get_order_list('all', p_attention => 'cancel_request')) is distinct from array['creq-1']
    or (public.get_dashboard_summary()->'attention'->>'cancel_request')::integer <> 1 then
    raise exception 'Attention filter is wrong';
  end if;
  if (select string_agg(external_order_id || ':' || cancel_requested, ',' order by external_order_id) from public.get_packing_queue() where external_order_id like 'creq-%')
      is distinct from 'creq-1:true,creq-2:false'
    or (select string_agg(external_order_id || ':' || cancel_requested, ',' order by external_order_id) from public.find_packing_package('CREQPKG'))
      is distinct from 'creq-1:true,creq-2:false'
    or not (select cancel_requested from public.get_order_detail(pg_temp.id_of('creq-1'))) then
    raise exception 'Packing flags are wrong';
  end if;
  -- Hanya peringatan: packing tetap bisa.
  perform public.record_stock_movement('CRQ-A', 'receipt', 2, null);
  perform public.mark_label_printed(pg_temp.id_of('creq-1'), 'CREQPKG');
  perform public.pack_order(pg_temp.id_of('creq-1'));
  if pg_temp.asked() not like 'creq-1:true%' then raise exception 'Packing removed the flag'; end if;
  perform public.unpack_order(pg_temp.id_of('creq-1'));
  perform public.record_stock_movement('CRQ-A', 'issue', 2, null);
end;
$$;

set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000002';
do $$
begin
  if (select string_agg(external_order_id || ':' || cancel_requested, ',' order by external_order_id) from public.get_hanca_deadlines() where sku = 'CRQ-A')
    is distinct from 'creq-1:true,creq-2:false' then raise exception 'PIC flags are wrong'; end if;
end;
$$;
set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000003';
do $$
begin
  if exists (select 1 from public.get_order_list('all')) or public.get_dashboard_summary() is not null then raise exception 'Seller can read warehouse orders'; end if;
end;
$$;

-- Pembeli menarik permintaannya, atau seller menolaknya.
reset role;
select pg_temp.sync('creq-1', 'AWAITING_SHIPMENT', '{"cancelRequested":false}');
set local role authenticated;
set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000001';
do $$ begin if pg_temp.asked() like '%true%' then raise exception 'The flag was not cleared'; end if; end; $$;

rollback;
