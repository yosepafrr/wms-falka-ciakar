begin;

insert into auth.users (id, email) values
  ('dc000000-0000-4000-8000-000000000001', 'rgrp-admin@fixture.invalid'),
  ('dc000000-0000-4000-8000-000000000002', 'rgrp-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'dc000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'dc000000-0000-4000-8000-000000000002';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('dc000000-0000-4000-8000-0000000000a1', 'shopee', 'rgrp-s', 'Toko Shopee'),
  ('dc000000-0000-4000-8000-0000000000a2', 'tiktok', 'rgrp-t', 'Toko TikTok');
insert into public.store_sellers (store_id, seller_id)
select id, 'dc000000-0000-4000-8000-000000000002' from public.marketplace_stores where external_shop_id like 'rgrp-%';
insert into public.master_products (sku, display_name, process_in_warehouse) values ('RGRP-JAS', 'Jas', true);

create temp table cases (name text, store text, status text, expected text) on commit drop;
insert into cases values
  ('t-return', 'a2', 'COMPLETED', 'returned'),
  ('t-refund', 'a2', 'DELIVERED', 'returned'),
  ('t-reject', 'a2', 'COMPLETED', 'completed'),
  ('t-refund-cancel', 'a2', 'COMPLETED', 'completed'),
  ('t-reject-then-return', 'a2', 'COMPLETED', 'returned'),
  ('t-other-store', 'a2', 'COMPLETED', 'completed'),
  ('t-unknown', 'a2', 'SOMETHING_NEW', 'returned'),
  ('s-refused', 'a1', 'SHIPPED', 'failed'),
  ('s-refused-cancel', 'a1', 'CANCELLED', 'failed'),
  ('s-return', 'a1', 'COMPLETED', 'returned'),
  ('s-to-return', 'a1', 'TO_RETURN', 'returned'),
  ('s-retry', 'a1', 'RETRY_SHIP', 'failed'),
  -- Pesanan yang masih dikerjakan gudang tidak berpindah walau ada data retur.
  ('s-ready', 'a1', 'READY_TO_SHIP', 'ready'),
  ('t-collect', 'a2', 'AWAITING_COLLECTION', 'arranged'),
  -- Diisi oleh penerimaan di gudang, tanpa data retur dari marketplace.
  ('s-received', 'a1', 'COMPLETED', 'returned'),
  ('t-came-back', 'a2', 'CANCELLED', 'failed'),
  ('s-wrong-entry', 'a1', 'COMPLETED', 'completed'),
  ('t-cancel', 'a2', 'CANCELLED', 'cancelled');
grant select on cases to authenticated;

insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items)
select gen_random_uuid(), ('dc000000-0000-4000-8000-0000000000' || store)::uuid, 'rgrp-' || name, now(), status, now(),
  '[{"sku": "RGRP-JAS", "product": "Jas", "quantity": 1}]' from cases;

insert into public.marketplace_returns (store_id, external_return_id, external_order_id, source_status, needs_goods, with_courier,
  items, requested_at, source_updated_at, stage, stage_since)
select ('dc000000-0000-4000-8000-0000000000' || v.store)::uuid, 'RG-' || v.n, 'rgrp-' || v.name, v.status, v.goods, v.courier, '[]', now(), now(),
  wms_private.return_stage(case v.store when 'a1' then 'shopee' else 'tiktok' end::public.marketplace_platform, v.status, v.goods, v.courier, false, null), now()
from (values
  (1, 'a2', 't-return', 'BUYER_SHIPPED_ITEM', true, false), (2, 'a2', 't-refund', 'RETURN_OR_REFUND_REQUEST_COMPLETE', false, false),
  (3, 'a2', 't-reject', 'REFUND_OR_RETURN_REQUEST_REJECT', true, false), (4, 'a2', 't-refund-cancel', 'RETURN_OR_REFUND_REQUEST_CANCEL', false, false),
  (5, 'a2', 't-reject-then-return', 'REFUND_OR_RETURN_REQUEST_REJECT', true, false), (6, 'a2', 't-reject-then-return', 'AWAITING_BUYER_SHIP', true, false),
  -- Nomor pesanan yang sama di toko lain tidak berpengaruh.
  (7, 'a1', 't-other-store', 'ACCEPTED', true, false), (8, 'a2', 't-unknown', 'BUYER_SHIPPED_ITEM', true, false),
  (9, 'a1', 's-refused', 'ACCEPTED', true, true), (10, 'a1', 's-refused-cancel', 'PROCESSING', true, true),
  (11, 'a1', 's-return', 'ACCEPTED', true, false), (12, 'a1', 's-ready', 'ACCEPTED', true, true),
  (13, 'a2', 't-collect', 'BUYER_SHIPPED_ITEM', true, false)
) as v(n, store, name, status, goods, courier);

insert into public.order_returns (order_id, reason, received_by, cancelled_by, cancelled_at)
select o.id, v.reason, 'dc000000-0000-4000-8000-000000000001',
  case when v.cancelled then 'dc000000-0000-4000-8000-000000000001'::uuid end, case when v.cancelled then now() end
from (values ('s-received', 'customer_return', false), ('t-came-back', 'failed_delivery', false), ('s-wrong-entry', 'customer_return', true)) as v(name, reason, cancelled)
join public.orders o on o.external_order_id = 'rgrp-' || v.name;

set local role authenticated;
set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000001';
do $$
declare
  v_case record;
  v_order record;
begin
  for v_case in select * from cases loop
    select l.id, l.status_group, l.source_status into v_order from public.get_order_list(p_search => 'rgrp-' || v_case.name) l
      where l.external_order_id = 'rgrp-' || v_case.name;
    if v_order.status_group is distinct from v_case.expected then
      raise exception '% is in % instead of %', v_case.name, v_order.status_group, v_case.expected;
    end if;
    -- Detail memakai kelompok yang sama dan status aslinya tidak berubah.
    if (select d.status_group || d.source_status from public.get_order_detail(v_order.id) d) is distinct from v_case.expected || v_case.status then
      raise exception 'Detail of % is wrong', v_case.name;
    end if;
  end loop;

  -- Jumlah di tab sama dengan isi tabnya.
  if exists (
    select 1 from (values ('failed'), ('returned'), ('cancelled'), ('completed')) as t(tab)
    where (select total from public.get_order_group_counts(p_search => 'rgrp-') where status_group = t.tab)
      is distinct from (select count(*) from public.get_order_list(p_tab => t.tab, p_search => 'rgrp-'))
      or (select count(*) from public.get_order_list(p_tab => t.tab, p_search => 'rgrp-')) <> (select count(*) from cases where expected = t.tab)
  ) then raise exception 'Tab counts are wrong'; end if;

  -- Batal yang pindah ke Pengantaran Gagal tidak menjadi bisa dikoreksi.
  if (select d.can_correct from public.get_order_list(p_search => 'rgrp-s-refused-cancel') l, public.get_order_detail(l.id) d) then
    raise exception 'Cancelled order became correctable';
  end if;
  -- 18 pesanan hari ini dikurangi tiga yang batal.
  if (select (d->>'shopee')::integer + (d->>'tiktok')::integer from jsonb_array_elements(public.get_dashboard_summary()->'daily') d
      where (d->>'date')::date = (now() at time zone 'Asia/Jakarta')::date)
    <> (select count(*) from cases where status <> 'CANCELLED') then raise exception 'Daily orders count cancelled orders'; end if;
end;
$$;

set local request.jwt.claim.sub = 'dc000000-0000-4000-8000-000000000002';
do $$
begin
  if exists (
    select 1 from cases c left join public.get_seller_orders('all') o on o.external_order_id = 'rgrp-' || c.name
    where o.status_group is distinct from c.expected
  ) then raise exception 'Seller sees a different group'; end if;
end;
$$;
reset role;

do $$
begin
  if has_function_privilege('authenticated', 'wms_private.order_display_group(uuid, text)', 'execute')
    or has_function_privilege('anon', 'public.get_order_detail(uuid)', 'execute')
    or has_function_privilege('anon', 'public.get_seller_orders(text, integer)', 'execute')
    or has_function_privilege('anon', 'public.get_dashboard_summary()', 'execute')
    or has_function_privilege('authenticated', 'wms_private.order_feed_filtered(text, uuid, text, boolean)', 'execute') then
    raise exception 'Order group privileges are too open';
  end if;
end;
$$;

rollback;
