begin;

insert into auth.users (id, email) values
  ('ba000000-0000-4000-8000-000000000001', 'mark-owner@fixture.invalid'), ('ba000000-0000-4000-8000-000000000002', 'mark-admin@fixture.invalid'),
  ('ba000000-0000-4000-8000-000000000003', 'mark-seller-a@fixture.invalid'), ('ba000000-0000-4000-8000-000000000004', 'mark-seller-b@fixture.invalid');
update public.profiles set role = 'owner' where id = 'ba000000-0000-4000-8000-000000000001';
update public.profiles set role = 'warehouse_admin' where id = 'ba000000-0000-4000-8000-000000000002';
update public.profiles set role = 'seller' where id in ('ba000000-0000-4000-8000-000000000003', 'ba000000-0000-4000-8000-000000000004');
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('ba000000-0000-4000-8000-0000000000a1', 'shopee', 'mark-a', 'Toko A'), ('ba000000-0000-4000-8000-0000000000a2', 'shopee', 'mark-b', 'Toko B');
insert into public.store_sellers (store_id, seller_id) values ('ba000000-0000-4000-8000-0000000000a1', 'ba000000-0000-4000-8000-000000000003'), ('ba000000-0000-4000-8000-0000000000a2', 'ba000000-0000-4000-8000-000000000004');
insert into public.master_products (sku, display_name, process_in_warehouse) values
  ('mrk-jas', 'Jas', true), ('mrk-cln', 'Celana', true), ('mrk-set', 'Setelan', true), ('mrk-off', 'Nonaktif', false);
insert into public.product_components (bundle_sku, component_sku, quantity) values ('mrk-set', 'mrk-cln', 1);
insert into public.stock_levels (sku, on_hand) values ('mrk-jas', 5);
insert into public.marketplace_catalog_products (store_id, external_product_id, display_name, images, variants) values
  ('ba000000-0000-4000-8000-0000000000a1', '1', 'Paket Jas Batik', '{}', '[{"id":"1","name":"L","sku":" paket-l "},{"id":"2","name":"M","sku":"MRK JAS"},{"id":"3","name":"S","sku":null}]'),
  ('ba000000-0000-4000-8000-0000000000a1', '2', 'Batik', '{}', '[{"id":"1","name":"L","sku":"batik-l"},{"id":"2","name":"M","sku":"mrk-jas"}]'),
  ('ba000000-0000-4000-8000-0000000000a2', '3', 'Paket B', '{}', '[{"id":"1","name":"L","sku":"paket-l"},{"id":"2","name":"M","sku":"batik-l"}]');
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items) values
  ('ba000000-0000-4000-8000-0000000000b1', 'ba000000-0000-4000-8000-0000000000a1', 'mark-1', now(), 'READY_TO_SHIP', now(), '[{"sku":"paket-l","product":"Paket","quantity":2}]'),
  ('ba000000-0000-4000-8000-0000000000b2', 'ba000000-0000-4000-8000-0000000000a2', 'mark-2', now(), 'READY_TO_SHIP', now(), '[{"sku":"paket-l","product":"Paket B","quantity":1},{"sku":"mrk-jas","product":"Jas","quantity":1}]'),
  ('ba000000-0000-4000-8000-0000000000b3', 'ba000000-0000-4000-8000-0000000000a1', 'mark-3', now(), 'READY_TO_SHIP', now(), '[{"sku":"mrk-jas","product":"Jas","quantity":1},{"sku":"batik-l","product":"Batik","quantity":1}]');

create function pg_temp.states(p_view text) returns text language sql as $$
  select string_agg((v->>'sku') || ':' || (v->>'state'), ',' order by v->>'sku')
  from public.get_seller_catalog(p_view) c, jsonb_array_elements(c.variants) v where v->>'sku' is not null;
$$;

set local role authenticated;
set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000003';
do $$
declare
  v_bad jsonb;
begin
  if pg_temp.states('all') <> 'batik-l:unknown,MRK JAS:similar,mrk-jas:warehouse,paket-l:unknown'
    and pg_temp.states('all') <> 'MRK JAS:similar,batik-l:unknown,mrk-jas:warehouse,paket-l:unknown' then
    raise exception 'Catalog states are wrong: %', pg_temp.states('all');
  end if;
  perform public.set_seller_products('ba000000-0000-4000-8000-0000000000a1', array['batik-l', 'mrk-jas', 'tidak-ada'], true);
  if pg_temp.states('own') <> 'batik-l:own' then
    raise exception 'Marking is wrong: %', pg_temp.states('own');
  end if;
  begin
    perform public.set_seller_products('ba000000-0000-4000-8000-0000000000a1', array['mrk-jas'], true);
    raise exception 'A warehouse product was marked';
  exception when no_data_found then null;
  end;
  begin
    perform public.set_seller_products('ba000000-0000-4000-8000-0000000000a2', array['batik-l'], true);
    raise exception 'Another store was marked';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a2', 'paket-l', '[{"sku":"mrk-jas","quantity":1}]');
    raise exception 'A bundle was proposed for another store';
  exception when insufficient_privilege then null;
  end;
  foreach v_bad in array array['[]', '{}', '[1]', '[{"name":"Batik","quantity":1}]', '[{"sku":"mrk-jas","quantity":0}]',
    '[{"sku":"mrk-jas","quantity":101}]', '[{"sku":"mrk-set","quantity":1}]', '[{"sku":"mrk-off","quantity":1}]',
    '[{"sku":"mrk-jas","name":"x","quantity":1}]', '[{"sku":"mrk-jas","quantity":1},{"sku":"mrk-jas","quantity":1}]',
    '[{"sku":"mrk-jas","quantity":1},{"name":"Batik L","quantity":1},{"name":"batik  l","quantity":1}]']::jsonb[] loop
    begin
      perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a1', 'paket-l', v_bad);
      raise exception 'Invalid contents were proposed: %', v_bad;
    exception when check_violation or no_data_found then null;
    end;
  end loop;
  begin
    perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a1', 'mrk-jas', '[{"sku":"mrk-cln","quantity":1}]');
    raise exception 'A warehouse SKU was proposed as a bundle';
  exception when unique_violation then null;
  end;
  perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a1', 'paket-l', '[{"sku":"mrk-cln","quantity":1}]');
  perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a1', 'paket-l', '[{"sku":"mrk-jas","quantity":1},{"name":"Batik L","quantity":1}]');
  if pg_temp.states('proposed') <> 'paket-l:proposed' then
    raise exception 'Proposal is not shown';
  end if;
  if (select count(*) from public.find_warehouse_products('mrk')) <> 2 then
    raise exception 'Product search is wrong';
  end if;
  if exists (select 1 from public.get_bundle_proposals()) or exists (select 1 from public.bundle_proposals)
    or exists (select 1 from public.seller_products) then
    raise exception 'A seller can read management data';
  end if;
  begin
    perform public.review_bundle_proposal((select (v->>'proposalId')::uuid from public.get_seller_catalog('proposed') c, jsonb_array_elements(c.variants) v), true);
    raise exception 'A seller approved a bundle';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.get_bundle_proposals()) then raise exception 'Warehouse admin reads proposals'; end if;
  begin
    perform public.set_seller_products('ba000000-0000-4000-8000-0000000000a1', array['batik-l'], false);
    raise exception 'Warehouse admin changed a mark';
  exception when insufficient_privilege then null;
  end;
  -- Tanda milik seller membuat barangnya dikenal saat packing.
  if not (select (seller_items->0->>'registered')::boolean from public.get_packing_queue() where external_order_id = 'mark-3') then
    raise exception 'A marked product is still unknown';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000001';
do $$
declare
  v_id uuid := (select id from public.get_bundle_proposals());
begin
  if exists (select 1 from public.list_unmatched_skus('ba000000-0000-4000-8000-0000000000a1') u, jsonb_array_elements(u.variants) v where v->>'sku' in ('batik-l', 'paket-l'))
    or not exists (select 1 from public.list_unmatched_skus('ba000000-0000-4000-8000-0000000000a1', 'own')) then
    raise exception 'Unmatched list ignores the marks';
  end if;
  begin
    perform public.review_bundle_proposal(v_id, false, ' ');
    raise exception 'Rejected without a reason';
  exception when check_violation then null;
  end;
  perform public.review_bundle_proposal(v_id, true);
  begin
    perform public.review_bundle_proposal(v_id, true);
    raise exception 'Reviewed twice';
  exception when no_data_found then null;
  end;
  if exists (select 1 from public.master_products where seller_store_id = 'ba000000-0000-4000-8000-0000000000a1' and supplied_by_seller and process_in_warehouse)
    or (select count(*) from public.master_products where seller_store_id = 'ba000000-0000-4000-8000-0000000000a1') <> 2 then
    raise exception 'Approval created the wrong products';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000002';
do $$
declare
  v_row record;
begin
  -- Pesanan lama toko A langsung mengikuti isi yang disetujui.
  select * into v_row from public.get_packing_queue() where external_order_id = 'mark-1';
  if v_row.items->0->>'sku' <> 'mrk-jas' or v_row.items->0->>'quantity' <> '2'
    or v_row.seller_items->0->>'product' <> 'Batik L' or v_row.seller_items->0->>'quantity' <> '2' then
    raise exception 'Approved contents are not used: %', v_row;
  end if;
  -- SKU yang sama di toko B tidak ikut menjadi paket toko A.
  select * into v_row from public.get_packing_queue() where external_order_id = 'mark-2';
  if jsonb_array_length(v_row.items) <> 1 or v_row.items->0->>'quantity' <> '1'
    or v_row.seller_items->0->>'product' <> 'Paket B' or (v_row.seller_items->0->>'registered')::boolean then
    raise exception 'A bundle leaked to another store: %', v_row;
  end if;
  if (select items->0 ? 'components' from public.get_order_detail('ba000000-0000-4000-8000-0000000000b2')) then
    raise exception 'Another store shows the bundle contents';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000004';
do $$
begin
  if exists (select 1 from public.get_seller_stock('paket-l')) then raise exception 'Another seller sees the bundle'; end if;
  if pg_temp.states('all') <> 'batik-l:unknown,paket-l:unknown' then raise exception 'Marks leaked: %', pg_temp.states('all'); end if;
  begin
    perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a2', 'paket-l', '[{"sku":"mrk-jas","quantity":1}]');
    raise exception 'A used bundle SKU was accepted';
  exception when unique_violation then null;
  end;
end;
$$;

-- Usulan perubahan pada paket yang sudah disetujui, ditolak, lalu ditarik.
set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000003';
do $$
begin
  if not exists (select 1 from public.get_seller_stock('paket-l')) then raise exception 'The seller lost the bundle'; end if;
  perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a1', 'paket-l', '[{"sku":"mrk-cln","quantity":1}]');
end;
$$;
set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000001';
select public.review_bundle_proposal(id, false, 'Celana habis') from public.get_bundle_proposals();
do $$
begin
  begin
    perform public.correct_order_item('ba000000-0000-4000-8000-0000000000b2', (select items->1->>'lineKey' from public.get_order_detail('ba000000-0000-4000-8000-0000000000b2')), 'x', 'paket-l', 1);
    raise exception 'A bundle of another store was used in a correction';
  exception when no_data_found then null;
  end;
end;
$$;
set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000003';
do $$
declare
  v_id uuid;
begin
  if pg_temp.states('all') not like '%paket-l:warehouse%' then raise exception 'A rejection removed the approved bundle'; end if;
  perform public.propose_bundle('ba000000-0000-4000-8000-0000000000a1', 'MRK JAS', '[{"sku":"mrk-cln","quantity":1}]');
  select (v->>'proposalId')::uuid into v_id from public.get_seller_catalog('proposed') c, jsonb_array_elements(c.variants) v;
  perform public.withdraw_bundle_proposal(v_id);
  if pg_temp.states('proposed') is not null then raise exception 'Proposal was not withdrawn'; end if;
  perform public.set_seller_products('ba000000-0000-4000-8000-0000000000a1', array['batik-l'], false);
  if pg_temp.states('own') is not null then raise exception 'Mark was not removed'; end if;
end;
$$;

reset role;
insert into public.master_products (sku, display_name, process_in_warehouse, supplied_by_seller)
values ('BATIK-L', 'Batik', false, true), ('MRK JAS', 'Jas', false, false);
set local role authenticated;
set local request.jwt.claim.sub = 'ba000000-0000-4000-8000-000000000003';
do $$
begin
  if not exists (select 1 from public.get_seller_catalog('own') c, jsonb_array_elements(c.variants) v
    where v->>'sku' = 'batik-l' and v->>'state' = 'own' and (v->>'masterSeller')::boolean)
    or pg_temp.states('all') not like '%MRK JAS:inactive%'
    or pg_temp.states('all') not like '%mrk-jas:warehouse%' then
    raise exception 'Kategori master seller, nonaktif, atau gudang salah';
  end if;
end;
$$;
rollback;
