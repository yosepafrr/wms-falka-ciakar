-- WMS-008: satu paket dapat berisi beberapa pesanan. Status cetak berlaku untuk paket di toko yang sama,
-- dan setiap paket memuat pesanan lain yang digabung.
begin;

create index orders_packages_idx on public.orders using gin (packages jsonb_path_ops);

-- Cetakan dari pesanan batal tetap dihitung karena labelnya sudah tercetak. Pesanan batal tidak ditampilkan sebagai isi paket.
create or replace function wms_private.packages_with_prints(p_order_id uuid, p_packages jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    p.package || jsonb_build_object(
      'printCount', x.total, 'printedAt', x.last_at, 'combinedOrders', c.orders
    ) order by p.line_number
  ), '[]'::jsonb)
  from jsonb_array_elements(p_packages) with ordinality as p(package, line_number)
  cross join lateral (
    select count(*)::integer as total, max(l.printed_at) as last_at
    from public.orders t
    join public.orders o on o.store_id = t.store_id
      and o.packages @> jsonb_build_array(jsonb_build_object('id', p.package->'id'))
    join public.label_prints l on l.order_id = o.id and l.package_id = p.package->>'id'
    where t.id = p_order_id
  ) x
  cross join lateral (
    select coalesce(jsonb_agg(
      jsonb_build_object('id', o.id, 'externalOrderId', o.external_order_id) order by o.external_order_id
    ), '[]'::jsonb) as orders
    from public.orders t
    join public.marketplace_stores s on s.id = t.store_id
    join public.orders o on o.store_id = t.store_id and o.id <> t.id
      and o.packages @> jsonb_build_array(jsonb_build_object('id', p.package->'id'))
    where t.id = p_order_id
      and wms_private.order_status_group(s.platform, o.source_status, false) <> 'cancelled'
  ) c;
$$;

commit;
