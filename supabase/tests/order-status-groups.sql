begin;

insert into auth.users (id, email) values
  ('a3000000-0000-4000-8000-000000000001', 'groups-warehouse@fixture.invalid'),
  ('a3000000-0000-4000-8000-000000000002', 'groups-seller@fixture.invalid');
insert into public.profiles (id, role) values
  ('a3000000-0000-4000-8000-000000000001', 'warehouse_admin'),
  ('a3000000-0000-4000-8000-000000000002', 'seller')
on conflict (id) do update set role = excluded.role;

insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('a3000000-0000-4000-8000-0000000000a1', 'shopee', 'groups-shopee', 'Grup Shopee'),
  ('a3000000-0000-4000-8000-0000000000a2', 'tiktok', 'groups-tiktok', 'Grup TikTok');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('GRP-A', 'Kemeja grup', true);

insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
select gen_random_uuid(), store_id, external_order_id, now() - (n || ' minutes')::interval, status, now(), items::jsonb
from (values
  (1, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-unpaid', 'UNPAID', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (2, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-ready', 'READY_TO_SHIP', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (3, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-packed', 'PROCESSED', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (4, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-retry', 'RETRY_SHIP', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (5, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-shipped', 'TO_CONFIRM_RECEIVE', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (6, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-return', 'TO_RETURN', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (7, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-cancel', 'CANCELLED', '[{"sku":"LAIN","product":"B","quantity":1}]'),
  (8, 'a3000000-0000-4000-8000-0000000000a2'::uuid, 'grp-t-hold', 'ON_HOLD', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (9, 'a3000000-0000-4000-8000-0000000000a2'::uuid, 'grp-t-transit', 'IN_TRANSIT', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (10, 'a3000000-0000-4000-8000-0000000000a2'::uuid, 'grp-t-delivered', 'DELIVERED', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (11, 'a3000000-0000-4000-8000-0000000000a2'::uuid, 'grp-t-new', 'SOMETHING_NEW', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (12, 'a3000000-0000-4000-8000-0000000000a1'::uuid, 'grp-s-arranged', 'PROCESSED', '[{"sku":"GRP-A","product":"A","quantity":1}]'),
  (13, 'a3000000-0000-4000-8000-0000000000a2'::uuid, 'grp-t-collect', 'AWAITING_COLLECTION', '[{"sku":"GRP-A","product":"A","quantity":1}]')
) as v(n, store_id, external_order_id, status, items);

insert into public.order_packings (order_id, packed_by)
select id, 'a3000000-0000-4000-8000-000000000001' from public.orders where external_order_id = 'grp-s-packed';

set local role authenticated;
set local request.jwt.claim.sub = 'a3000000-0000-4000-8000-000000000001';

do $$
declare
  v_expected jsonb := '{
    "grp-s-unpaid":"unpaid","grp-s-ready":"ready","grp-s-packed":"packed","grp-s-retry":"failed",
    "grp-s-shipped":"shipped","grp-s-return":"returned","grp-s-cancel":"cancelled","grp-t-hold":"unpaid",
    "grp-t-transit":"shipped","grp-t-delivered":"completed","grp-t-new":"other",
    "grp-s-arranged":"arranged","grp-t-collect":"arranged"
  }';
  v_key text;
begin
  for v_key in select jsonb_object_keys(v_expected) loop
    if (select status_group from public.get_order_list('all') where external_order_id = v_key)
        is distinct from v_expected->>v_key then
      raise exception 'Order % is in the wrong status group', v_key;
    end if;
  end loop;

  if (select array_agg(external_order_id) from public.get_order_list('unpaid') where external_order_id like 'grp-%')
      is distinct from array['grp-s-unpaid', 'grp-t-hold'] then
    raise exception 'Status group filter is wrong';
  end if;
  if exists (select 1 from public.get_order_list(p_warehouse_only => true) where external_order_id = 'grp-s-cancel') then
    raise exception 'Warehouse-only list shows orders without warehouse products';
  end if;
  if (select total from public.get_order_group_counts() where status_group = 'shipped') < 2 then
    raise exception 'Status group counts are wrong';
  end if;
  if (select array_agg(external_order_id order by external_order_id) from public.get_order_list('to_ship')
      where external_order_id like 'grp-%') is distinct from array['grp-s-arranged', 'grp-s-packed', 'grp-s-ready', 'grp-t-collect'] then
    raise exception 'Perlu Dikirim tab does not combine ready and packed orders';
  end if;
  if (select array_agg(external_order_id) from public.get_order_list('to_ship', 'pending') where external_order_id like 'grp-%')
      is distinct from array['grp-s-ready']
    or (select array_agg(external_order_id order by external_order_id) from public.get_order_list('to_ship', 'done')
      where external_order_id like 'grp-%') is distinct from array['grp-s-arranged', 'grp-t-collect']
    or (select array_agg(external_order_id) from public.get_order_list('to_ship', 'packed') where external_order_id like 'grp-%')
      is distinct from array['grp-s-packed'] then
    raise exception 'Processed filter is wrong';
  end if;
  if exists (select 1 from public.get_order_list(p_platform => 'tiktok') where external_order_id like 'grp-s-%')
    or (select count(*) from public.get_order_list(p_store_id => 'a3000000-0000-4000-8000-0000000000a2')) <> 5 then
    raise exception 'Platform or store filter is wrong';
  end if;
  if (select array_agg(external_order_id) from public.get_order_list(p_search => 'grp-t-tra')) is distinct from array['grp-t-transit']
    or not exists (select 1 from public.get_order_list(p_search => 'lain') where external_order_id = 'grp-s-cancel') then
    raise exception 'Search by order id or product is wrong';
  end if;
  if (select external_order_id from public.get_order_list(p_store_id => 'a3000000-0000-4000-8000-0000000000a1', p_sort => 'oldest') limit 1)
      <> 'grp-s-arranged'
    or (select external_order_id from public.get_order_list(p_store_id => 'a3000000-0000-4000-8000-0000000000a1') limit 1)
      <> 'grp-s-unpaid' then
    raise exception 'Sort order is wrong';
  end if;
  if (select total from public.get_order_group_counts(p_platform => 'tiktok') where status_group = 'unpaid') <> 1 then
    raise exception 'Counts ignore the platform filter';
  end if;
end;
$$;

-- Pengajuan Shopee tetap ada di daftar kerja, termasuk jika sudah dipacking.
reset role;
update public.orders set source_status = 'IN_CANCEL'
where external_order_id in ('grp-s-ready', 'grp-s-packed');
set local role authenticated;
do $$
begin
  if (select count(*) from public.get_order_list('to_ship', p_attention => 'cancel_request')
      where external_order_id in ('grp-s-ready', 'grp-s-packed') and cancel_requested) <> 2
    or exists (select 1 from public.get_order_list('cancelled') where external_order_id in ('grp-s-ready', 'grp-s-packed'))
    or not exists (select 1 from public.get_order_list('to_ship', 'packed') where external_order_id = 'grp-s-packed')
    or not exists (select 1 from public.get_packing_queue() where external_order_id = 'grp-s-ready' and cancel_requested and not ready)
    or (public.get_dashboard_summary()->'attention'->>'cancel_request')::integer <> 2 then
    raise exception 'Pending Shopee cancellations must stay visible without being cancelled';
  end if;
end;
$$;

set local request.jwt.claim.sub = 'a3000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.get_order_list('all')) or exists (select 1 from public.get_order_group_counts()) then
    raise exception 'Seller can read the warehouse order list';
  end if;
end;
$$;

rollback;
