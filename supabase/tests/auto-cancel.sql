begin;

-- Contoh dari pemilik proses: batas kirim Senin 21 Desember 2026 pukul 23.59 WIB.
do $$
declare
  v_ship timestamptz := '2026-12-21 23:59:59+07';
  v_row record;
begin
  for v_row in select * from (values
    ('shopee', 'READY_TO_SHIP', 'Reguler (Cashless)', null::timestamptz, date '2026-12-22'),
    ('shopee', 'PROCESSED', 'Reguler (Cashless) SPX Standard', null, '2026-12-24'),
    ('shopee', 'PROCESSED', 'Hemat Kargo', null, '2026-12-24'),
    ('shopee', 'PROCESSED', null, null, '2026-12-24'),
    ('shopee', 'RETRY_SHIP', 'Reguler (Cashless)', null, '2026-12-24'),
    ('shopee', 'PROCESSED', 'Next Day', null, '2026-12-23'),
    ('shopee', 'PROCESSED', 'SPX Sameday', null, '2026-12-23'),
    ('shopee', 'PROCESSED', 'SPX Instant', null, '2026-12-23'),
    ('tiktok', 'AWAITING_SHIPMENT', null, '2026-12-23 23:59:59+07', '2026-12-23'),
    ('tiktok', 'AWAITING_COLLECTION', null, '2026-12-24 00:00:00+07', '2026-12-23'),
    -- Tanpa waktu dari TikTok Shop, WMS tidak menebak.
    ('tiktok', 'AWAITING_SHIPMENT', null, null, null),
    ('manual', 'READY', null, null, null)
  ) as e(platform, status, service, cancel_by, expected) loop
    if wms_private.auto_cancel_date(v_row.platform::public.marketplace_platform, v_row.status, v_row.service, v_ship, v_row.cancel_by)
        is distinct from v_row.expected then
      raise exception 'Auto cancel date is wrong for %', v_row;
    end if;
  end loop;
end;
$$;

insert into auth.users (id, email) values
  ('ac000000-0000-4000-8000-000000000001', 'cancel-admin@fixture.invalid'),
  ('ac000000-0000-4000-8000-000000000002', 'cancel-seller@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'ac000000-0000-4000-8000-000000000001';
update public.profiles set role = 'seller' where id = 'ac000000-0000-4000-8000-000000000002';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('ac000000-0000-4000-8000-0000000000a1', 'shopee', 'cancel-shopee', 'Batal Shopee'),
  ('ac000000-0000-4000-8000-0000000000a2', 'tiktok', 'cancel-tiktok', 'Batal TikTok');

insert into public.master_products (sku, display_name, process_in_warehouse) values ('CX-A', 'Kemeja', true);

-- d = akhir hari ini WIB.
insert into public.orders (store_id, external_order_id, ordered_at, source_status, source_updated_at, items, ship_by, cancel_by)
select v.store_id::uuid, v.external_order_id, now(), v.status, now(), '[{"sku":"CX-A","product":"A","quantity":1}]', d.day_end + v.ship, d.day_end + v.cancel
from (select ((now() at time zone 'Asia/Jakarta')::date + 1)::timestamp at time zone 'Asia/Jakarta' - interval '1 second' as day_end) d,
(values
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-new-today', 'READY_TO_SHIP', interval '-1 day', null::interval),
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-new-tomorrow', 'READY_TO_SHIP', '0', null),
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-arranged-late', 'PROCESSED', '-1 day', null),
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-arranged-tomorrow', 'PROCESSED', '-2 days', null),
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-arranged-past', 'PROCESSED', '-5 days', null),
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-shipped', 'SHIPPED', '-3 days', null),
  ('ac000000-0000-4000-8000-0000000000a1', 'cx-s-cancelled', 'CANCELLED', '-3 days', null),
  ('ac000000-0000-4000-8000-0000000000a2', 'cx-t-today', 'AWAITING_SHIPMENT', '-2 days', '0'),
  ('ac000000-0000-4000-8000-0000000000a2', 'cx-t-tomorrow', 'AWAITING_COLLECTION', '-1 day', '1 day'),
  ('ac000000-0000-4000-8000-0000000000a2', 'cx-t-later', 'AWAITING_SHIPMENT', '0', '2 days'),
  ('ac000000-0000-4000-8000-0000000000a2', 'cx-t-unknown', 'AWAITING_SHIPMENT', '-2 days', null)
) as v(store_id, external_order_id, status, ship, cancel);

set local role authenticated;
set local request.jwt.claim.sub = 'ac000000-0000-4000-8000-000000000001';
do $$
declare
  v_summary jsonb := public.get_dashboard_summary()->'autoCancel';
  v_kind text;
  v_expected text[];
begin
  for v_kind, v_expected in select * from (values
    ('today', array['cx-s-arranged-past', 'cx-s-new-today', 'cx-t-today']),
    ('tomorrow', array['cx-s-arranged-tomorrow', 'cx-s-new-tomorrow', 'cx-t-tomorrow'])
  ) as e(kind, orders) loop
    if (select array_agg(external_order_id order by external_order_id)
        from public.get_order_list('to_ship', p_warehouse_only => true, p_attention => 'cancel_' || v_kind)
        where external_order_id like 'cx-%') is distinct from v_expected then
      raise exception 'Auto cancel list % is wrong', v_kind;
    end if;
    if (select coalesce(sum(total), 0) from public.get_order_group_counts(p_warehouse_only => true, p_attention => 'cancel_' || v_kind))
        <> (v_summary->>v_kind)::integer then
      raise exception 'Auto cancel count % differs from the dashboard', v_kind;
    end if;
  end loop;
  -- Hari ini didahulukan, dan jam hanya ada untuk TikTok Shop.
  if jsonb_array_length(v_summary->'orders') <> 5 or not (v_summary->'orders'->0->>'today')::boolean
    or exists (
      select 1 from jsonb_array_elements(v_summary->'orders') o
      where (o->>'platform' = 'tiktok') <> (o->>'cancelBy' is not null)
    ) then
    raise exception 'Auto cancel orders are wrong: %', v_summary;
  end if;
end;
$$;

set local request.jwt.claim.sub = 'ac000000-0000-4000-8000-000000000002';
do $$
begin
  if public.get_dashboard_summary() is not null or exists (select 1 from public.get_order_list(p_warehouse_only => true, p_attention => 'cancel_today')) then
    raise exception 'Seller can read the auto cancel alert';
  end if;
end;
$$;

rollback;
