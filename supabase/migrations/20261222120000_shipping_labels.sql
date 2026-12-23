-- WMS-008: status cetak label per paket. Daftar dan detail pesanan memuat pengiriman, komponen, dan koreksi.
begin;

-- Satu baris per konfirmasi cetak. Cetak ulang menambah baris baru.
create table public.label_prints (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id),
  package_id text not null check (char_length(package_id) between 1 and 96),
  printed_by uuid not null references public.profiles (id),
  printed_at timestamptz not null default now()
);

create index label_prints_order_idx on public.label_prints (order_id, package_id, printed_at desc);
alter table public.label_prints enable row level security;
revoke all on public.label_prints from public, anon, authenticated;

create function wms_private.has_package(p_packages jsonb, p_package_id text)
returns boolean language sql immutable set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(p_packages) p where p->>'id' = p_package_id);
$$;

create function wms_private.packages_with_prints(p_order_id uuid, p_packages jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    p.package || jsonb_build_object('printCount', x.total, 'printedAt', x.last_at) order by p.line_number
  ), '[]'::jsonb)
  from jsonb_array_elements(p_packages) with ordinality as p(package, line_number)
  cross join lateral (
    select count(*)::integer as total, max(l.printed_at) as last_at
    from public.label_prints l
    where l.order_id = p_order_id and l.package_id = p.package->>'id'
  ) x;
$$;

-- Menambahkan komponen paket ke setiap baris untuk ditampilkan. Jumlah sudah dikali jumlah paket.
create function wms_private.items_with_components(p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    l.item || coalesce((
      select jsonb_build_object('components', jsonb_agg(jsonb_build_object(
        'sku', c.component_sku, 'product', m.display_name,
        'quantity', c.quantity * (l.item->>'quantity')::integer
      ) order by m.display_name, c.component_sku))
      from public.product_components c
      join public.master_products m on m.sku = c.component_sku
      where c.bundle_sku = btrim(l.item->>'sku')
      having count(*) > 0
    ), '{}'::jsonb) order by l.line_number
  ), '[]'::jsonb)
  from jsonb_array_elements(p_items) with ordinality as l(item, line_number);
$$;

create function public.mark_label_printed(p_order_id uuid, p_package_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  if not exists (
    select 1 from public.orders o where o.id = p_order_id and wms_private.has_package(o.packages, p_package_id)
  ) then
    raise no_data_found using message = 'Package was not found';
  end if;
  insert into public.label_prints (order_id, package_id, printed_by)
    values (p_order_id, p_package_id, (select auth.uid()));
end;
$$;

-- Dipakai Edge Function shipping-label. Hanya service_role yang menerima token terenkripsi.
create function public.get_label_request(p_order_id uuid, p_package_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'storeId', s.id, 'orderId', o.external_order_id, 'platform', s.platform, 'shopId', s.external_shop_id,
    'shopCipher', l.shop_cipher, 'authorizationId', a.id, 'accountId', a.external_account_id,
    'encryptedTokens', a.encrypted_tokens,
    'trackingNumber', p.package->>'trackingNumber',
    'arranged', wms_private.order_status_group(s.platform, o.source_status, false) = 'arranged'
  )
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  join wms_private.marketplace_store_links l on l.store_id = s.id
  join wms_private.marketplace_authorizations a on a.id = l.authorization_id
  cross join lateral jsonb_array_elements(o.packages) as p(package)
  where o.id = p_order_id and p.package->>'id' = p_package_id
  limit 1;
$$;

-- Token toko hanya diperbarui worker. Permintaan ini membuat worker mengambil ulang pesanan sekaligus menyegarkan token.
create function public.request_order_refresh(p_order_id uuid)
returns void language sql security definer set search_path = '' as $$
  insert into wms_private.marketplace_events (store_id, external_order_id, delivery_key)
    select o.store_id, o.external_order_id,
      'refresh:' || date_trunc('minute', now())::text || ':' || o.external_order_id
    from public.orders o where o.id = p_order_id
  on conflict (store_id, delivery_key) do nothing;
$$;

drop function public.get_order_list(text, text, text, uuid, text, boolean, text, integer);
drop function public.get_order_group_counts(text, uuid, text, boolean);
drop function wms_private.order_feed_filtered(text, uuid, text, boolean);

create function wms_private.order_feed_filtered(
  p_platform text, p_store_id uuid, p_search text, p_warehouse_only boolean
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_id uuid, store_name text, platform public.marketplace_platform,
  status_group text, packed_at timestamptz, ship_by timestamptz, buyer_message text,
  shipping_service text, shipping_carrier text, packages jsonb
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    case when p_warehouse_only then eligible.items else o.work_items end,
    s.id, s.display_name, s.platform,
    wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null),
    k.packed_at, o.ship_by, o.buyer_message, o.shipping_service, o.shipping_carrier, o.packages
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select jsonb_agg(item order by line_number) as items
    from jsonb_array_elements(o.work_items) with ordinality as lines(item, line_number)
    join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  ) eligible
  where wms_private.has_warehouse_access()
    and (not p_warehouse_only or eligible.items is not null)
    and (coalesce(p_platform, 'all') = 'all' or s.platform::text = p_platform)
    and (p_store_id is null or s.id = p_store_id)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(o.external_order_id), lower(btrim(p_search))) > 0
      or strpos(lower(o.work_items::text), lower(btrim(p_search))) > 0
      or strpos(lower(o.packages::text), lower(btrim(p_search))) > 0
    );
$$;

-- p_sort: newest, oldest, atau deadline (tenggat kirim terdekat, tanpa tenggat di akhir).
create function public.get_order_list(
  p_tab text default 'all',
  p_processed text default 'all',
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false,
  p_sort text default 'newest',
  p_offset integer default 0
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_id uuid, store_name text, platform public.marketplace_platform,
  status_group text, packed_at timestamptz, ship_by timestamptz, due_status text,
  has_buyer_message boolean, shipping_service text, shipping_carrier text, packages jsonb
)
language sql stable security definer set search_path = '' as $$
  with page as (
    select f.*, row_number() over (
      order by
        case when p_sort = 'deadline' then f.ship_by end asc nulls last,
        case when p_sort in ('oldest', 'deadline') then f.ordered_at end asc,
        case when p_sort in ('oldest', 'deadline') then f.id end asc,
        f.ordered_at desc, f.id desc
    ) as position
    from wms_private.order_feed_filtered(p_platform, p_store_id, p_search, coalesce(p_warehouse_only, false)) f
    where case coalesce(p_tab, 'all')
        when 'all' then true
        when 'to_ship' then case coalesce(p_processed, 'all')
          when 'pending' then f.status_group = 'ready'
          when 'done' then f.status_group = 'arranged'
          when 'packed' then f.status_group = 'packed'
          else f.status_group in ('ready', 'arranged', 'packed')
        end
        else f.status_group = p_tab
      end
    order by position
    limit 21 offset greatest(coalesce(p_offset, 0), 0)
  )
  select p.id, p.external_order_id, p.ordered_at, p.source_status,
    wms_private.items_with_components(p.items),
    p.store_id, p.store_name, p.platform, p.status_group, p.packed_at, p.ship_by,
    wms_private.due_status(p.ship_by, p.status_group, now()),
    p.buyer_message is not null, p.shipping_service, p.shipping_carrier,
    wms_private.packages_with_prints(p.id, p.packages)
  from page p
  order by p.position;
$$;

create function public.get_order_group_counts(
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false
)
returns table (status_group text, total integer)
language sql stable security definer set search_path = '' as $$
  select f.status_group, count(*)::integer
  from wms_private.order_feed_filtered(p_platform, p_store_id, p_search, coalesce(p_warehouse_only, false)) f
  group by f.status_group;
$$;

-- lines = kebutuhan barang gudang setelah paket dipecah, beserta tahap produksinya. Kosong bila sudah dipacking.
create function public.get_order_detail(p_order_id uuid)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_name text, platform public.marketplace_platform, status_group text, packed_at timestamptz,
  ship_by timestamptz, due_status text, buyer_message text, shipping_service text, shipping_carrier text,
  packages jsonb, can_print boolean, can_correct boolean, lines jsonb, corrections jsonb, synced_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    wms_private.items_with_components(o.work_items),
    s.display_name, s.platform, g.status_group, k.packed_at,
    o.ship_by, wms_private.due_status(o.ship_by, g.status_group, now()),
    o.buyer_message, o.shipping_service, o.shipping_carrier,
    wms_private.packages_with_prints(o.id, o.packages),
    wms_private.order_status_group(s.platform, o.source_status, false) = 'arranged',
    wms_private.has_management_access() and k.order_id is null
      and g.status_group in ('unpaid', 'ready', 'arranged', 'failed'),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.product, a.sku)
      from wms_private.pipeline_allocation() a where a.order_id = o.id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'originalSku', c.original_sku, 'originalQuantity', c.original_quantity,
        'sku', c.sku, 'quantity', c.quantity, 'reason', c.reason,
        'correctedBy', p.display_name, 'correctedAt', c.corrected_at
      ) order by c.id desc)
      from public.order_item_corrections c
      join public.profiles p on p.id = c.corrected_by
      where c.order_id = o.id
    ), '[]'::jsonb),
    o.synced_at
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group
  ) g
  where o.id = p_order_id and wms_private.has_warehouse_access();
$$;

revoke all on function
  wms_private.has_package(jsonb, text),
  wms_private.packages_with_prints(uuid, jsonb),
  wms_private.items_with_components(jsonb),
  wms_private.order_feed_filtered(text, uuid, text, boolean),
  public.mark_label_printed(uuid, text),
  public.get_label_request(uuid, text),
  public.request_order_refresh(uuid),
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer),
  public.get_order_group_counts(text, uuid, text, boolean),
  public.get_order_detail(uuid)
  from public, anon, authenticated;
grant execute on function
  public.mark_label_printed(uuid, text),
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer),
  public.get_order_group_counts(text, uuid, text, boolean),
  public.get_order_detail(uuid)
  to authenticated;
grant execute on function public.get_label_request(uuid, text), public.request_order_refresh(uuid) to service_role;

commit;
