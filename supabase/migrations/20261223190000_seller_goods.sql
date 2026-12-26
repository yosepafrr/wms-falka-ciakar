-- WMS-029: barang milik seller yang digabung dengan barang gudang dalam satu pesanan (ADR-025).
begin;

alter table public.master_products add column supplied_by_seller boolean not null default false,
  add constraint master_products_one_source check (not (process_in_warehouse and supplied_by_seller));

-- Barang yang sudah diterima dari seller, per pesanan. Berlaku selama jumlahnya masih mencukupi.
create table public.order_seller_receipts (
  order_id uuid not null references public.orders (id) on delete cascade,
  item_key text not null,
  quantity integer not null check (quantity > 0),
  received_by uuid not null references public.profiles (id),
  received_at timestamptz not null default now(),
  primary key (order_id, item_key)
);
alter table public.order_seller_receipts enable row level security;
revoke all on public.order_seller_receipts from public, anon, authenticated;

-- Barang seller tidak pernah menjadi kebutuhan stok, packing, atau produksi gudang.
create or replace function wms_private.warehouse_lines(p_items jsonb)
returns table (sku text, quantity integer, product text, variant text, image_url text)
language sql stable security definer set search_path = '' as $$
  select p.sku,
    sum(c.quantity * case when c.per_bundle then (item->>'quantity')::integer else 1 end)::integer,
    min(p.display_name),
    -- Varian pada baris pesanan milik paketnya, bukan milik komponen.
    min(nullif(btrim(item->>'variant'), '')) filter (where not c.is_component),
    coalesce(min(p.image_url), min(nullif(item->>'imageUrl', '')))
  from jsonb_array_elements(p_items) as lines(item)
  join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  cross join lateral (
    select e.sku, e.quantity, false as per_bundle, true as is_component
      from jsonb_to_recordset(item->'contents') as e(sku text, quantity integer)
    union all
    select b.component_sku, b.quantity, true, true
      from public.product_components b
      where b.bundle_sku = m.sku and item->'contents' is null
    union all
    select m.sku, 1, true, false
      where item->'contents' is null and not wms_private.is_bundle(m.sku)
  ) c
  join public.master_products p on p.sku = c.sku and not p.supplied_by_seller
  where item->>'quantity' ~ '^[1-9][0-9]{0,6}$'
  group by p.sku;
$$;

-- Isi pesanan yang tidak disiapkan gudang: barang seller di dalam paket, dan baris di luar SKU gudang.
create function wms_private.seller_lines(p_items jsonb)
returns table (
  item_key text, sku text, product text, variant text, image_url text, quantity integer, registered boolean
)
language sql stable security definer set search_path = '' as $$
  with lines as (
    select item, nullif(btrim(item->>'sku'), '') as sku, m.display_name, m.image_url,
      coalesce(m.process_in_warehouse, false) as in_warehouse, coalesce(m.supplied_by_seller, false) as registered
    from jsonb_array_elements(p_items) as l(item)
    left join public.master_products m on m.sku = btrim(item->>'sku')
    where item->>'quantity' ~ '^[1-9][0-9]{0,6}$'
  ),
  parts as (
    select l.sku, l.item->>'lineKey' as line_key,
      case when l.registered then l.display_name else l.item->>'product' end as product,
      l.item->>'variant' as variant, coalesce(l.image_url, l.item->>'imageUrl') as image_url,
      (l.item->>'quantity')::integer as quantity, l.registered
    from lines l where not l.in_warehouse
    union all
    select p.sku, null, p.display_name, null, p.image_url,
      c.quantity * case when c.per_bundle then (l.item->>'quantity')::integer else 1 end, true
    from lines l
    cross join lateral (
      select e.sku, e.quantity, false as per_bundle
        from jsonb_to_recordset(l.item->'contents') as e(sku text, quantity integer)
      union all
      select b.component_sku, b.quantity, true
        from public.product_components b
        where b.bundle_sku = l.sku and l.item->'contents' is null
    ) c
    join public.master_products p on p.sku = c.sku and p.supplied_by_seller
    where l.in_warehouse
  )
  select coalesce(p.sku, 'line:' || coalesce(p.line_key, '')), min(p.sku), min(p.product),
    min(nullif(btrim(p.variant), '')), min(nullif(p.image_url, '')), sum(p.quantity)::integer, bool_and(p.registered)
  from parts p
  group by coalesce(p.sku, 'line:' || coalesce(p.line_key, ''));
$$;

create function wms_private.seller_items(p_order_id uuid, p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', l.item_key, 'sku', l.sku, 'product', l.product, 'variant', l.variant, 'imageUrl', l.image_url,
    'quantity', l.quantity, 'registered', l.registered,
    'receivedAt', case when r.quantity >= l.quantity then r.received_at end
  ) order by l.product, l.item_key), '[]'::jsonb)
  from wms_private.seller_lines(p_items) l
  left join public.order_seller_receipts r on r.order_id = p_order_id and r.item_key = l.item_key;
$$;

create function public.set_seller_item_received(p_order_id uuid, p_item_key text, p_received boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
  v_awaiting boolean;
  v_quantity integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  select o.work_items, wms_private.is_awaiting_packing(s.platform, o.source_status)
    into v_items, v_awaiting
  from public.orders o join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id for update of o;
  if not found then
    raise no_data_found using message = 'Order was not found';
  end if;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise check_violation using message = 'Order is already packed';
  end if;
  if not v_awaiting then
    raise check_violation using message = 'Order is not awaiting packing';
  end if;
  select l.quantity into v_quantity from wms_private.seller_lines(v_items) l where l.item_key = p_item_key;
  if v_quantity is null or not exists (select 1 from wms_private.warehouse_lines(v_items)) then
    raise no_data_found using message = 'Seller item was not found';
  end if;
  if coalesce(p_received, false) then
    insert into public.order_seller_receipts (order_id, item_key, quantity, received_by)
      values (p_order_id, p_item_key, v_quantity, (select auth.uid()))
      on conflict (order_id, item_key) do update
        set quantity = excluded.quantity, received_by = excluded.received_by, received_at = now();
  else
    delete from public.order_seller_receipts where order_id = p_order_id and item_key = p_item_key;
  end if;
end;
$$;

create or replace function public.pack_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_platform public.marketplace_platform;
  v_status text;
  v_items jsonb;
  v_ordered_at timestamptz;
  v_line record;
  v_on_hand integer;
  v_older integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  select s.platform, o.source_status, o.work_items, o.ordered_at
    into v_platform, v_status, v_items, v_ordered_at
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id
  for update of o;
  if not found then
    raise no_data_found using message = 'Order was not found';
  end if;
  if not wms_private.is_awaiting_packing(v_platform, v_status) then
    raise check_violation using message = 'Order is not awaiting packing';
  end if;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise unique_violation using message = 'Order is already packed';
  end if;
  if not exists (select 1 from wms_private.warehouse_lines(v_items)) then
    raise check_violation using message = 'Order has no warehouse items';
  end if;

  if exists (
    select 1 from wms_private.seller_lines(v_items) l
    left join public.order_seller_receipts r on r.order_id = p_order_id and r.item_key = l.item_key
    where coalesce(r.quantity, 0) < l.quantity
  ) then
    raise check_violation using message = 'Seller goods are not received';
  end if;

  for v_line in select l.sku, l.quantity from wms_private.warehouse_lines(v_items) l order by l.sku loop
    insert into public.stock_levels (sku) values (v_line.sku) on conflict do nothing;
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
    select coalesce(sum(r.quantity), 0) into v_older
    from wms_private.reserved_lines() r
    where r.sku = v_line.sku and (r.ordered_at, r.order_id) < (v_ordered_at, p_order_id);
    if v_on_hand - v_older < v_line.quantity then
      raise check_violation using message = format('Stock is not enough for SKU %s', v_line.sku);
    end if;

    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
    values (v_line.sku, 'pack', -v_line.quantity, v_on_hand - v_line.quantity, (select auth.uid()), p_order_id);
    update public.stock_levels l set on_hand = v_on_hand - v_line.quantity, updated_at = now()
    where l.sku = v_line.sku;
  end loop;

  insert into public.order_packings (order_id, packed_by) values (p_order_id, (select auth.uid()));
end;
$$;

-- Komponen paket harus tetap punya sumber: gudang atau seller.
drop trigger keep_component_active on public.master_products;
create trigger keep_component_active
  before update of process_in_warehouse, supplied_by_seller on public.master_products
  for each row when (
    (old.process_in_warehouse or old.supplied_by_seller)
    and not new.process_in_warehouse and not new.supplied_by_seller
  )
  execute function wms_private.keep_component_active();

create function wms_private.check_seller_product()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if wms_private.is_bundle(new.sku) then
    raise check_violation using message = 'A seller product cannot be a bundle';
  end if;
  if exists (
    select 1 from wms_private.pipeline_levels() v
    where v.sku = new.sku and v.rak + v.finishing + v.sewing + v.cut > 0
  ) then
    raise check_violation using message = 'Product still has warehouse stock';
  end if;
  return new;
end;
$$;
create trigger check_seller_product
  before update of supplied_by_seller on public.master_products
  for each row when (new.supplied_by_seller and not old.supplied_by_seller)
  execute function wms_private.check_seller_product();

create or replace function wms_private.reject_bundle_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if wms_private.is_bundle(new.sku) then
    raise check_violation using message = 'Bundle stock is tracked by component';
  end if;
  if exists (select 1 from public.master_products where sku = new.sku and supplied_by_seller) then
    raise check_violation using message = 'Seller product has no warehouse stock';
  end if;
  return new;
end;
$$;

create or replace function public.set_product_components(p_bundle_sku text, p_components jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Product management access is required';
  end if;
  if p_components is null or jsonb_typeof(p_components) <> 'array' or jsonb_array_length(p_components) > 20 then
    raise check_violation using message = 'Component list is not valid';
  end if;
  -- Perubahan BOM diserialkan agar dua penyimpanan bersamaan tidak membentuk paket bertingkat.
  perform pg_advisory_xact_lock(840271, 2);
  if not exists (select 1 from public.master_products where sku = p_bundle_sku) then
    raise no_data_found using message = 'Bundle product was not found';
  end if;
  if jsonb_array_length(p_components) > 0 and exists (
    select 1 from public.master_products where sku = p_bundle_sku and supplied_by_seller
  ) then
    raise check_violation using message = 'A seller product cannot become a bundle';
  end if;
  if jsonb_array_length(p_components) > 0 and exists (
    select 1 from public.product_components where component_sku = p_bundle_sku
  ) then
    raise check_violation using message = 'A component cannot become a bundle';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_components) as c(sku text, quantity integer)
    where c.sku = p_bundle_sku or wms_private.is_bundle(c.sku)
  ) then
    raise check_violation using message = 'A bundle cannot contain another bundle';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_components) as c(sku text, quantity integer)
    left join public.master_products m on m.sku = c.sku
    where m.sku is null
  ) then
    raise no_data_found using message = 'Component product was not found';
  end if;

  delete from public.product_components where bundle_sku = p_bundle_sku;
  insert into public.product_components (bundle_sku, component_sku, quantity)
    select p_bundle_sku, c.sku, c.quantity
    from jsonb_to_recordset(p_components) as c(sku text, quantity integer);
  -- Komponen selain barang seller dipotong, dijahit, dan disimpan gudang.
  update public.master_products set process_in_warehouse = true
    where not process_in_warehouse and not supplied_by_seller
      and sku in (select component_sku from public.product_components where bundle_sku = p_bundle_sku);
end;
$$;

create or replace function public.correct_order_item(
  p_order_id uuid, p_line_key text, p_reason text,
  p_sku text default null, p_quantity integer default null, p_components jsonb default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
  v_group text;
  v_line jsonb;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Order correction access is required';
  end if;
  if v_reason is null or char_length(v_reason) > 500 then
    raise check_violation using message = 'Correction reason is required';
  end if;
  if (p_sku is null) <> (p_quantity is null) or p_quantity not between 1 and 9999 then
    raise check_violation using message = 'Correction quantity is out of range';
  end if;

  select o.items, wms_private.order_status_group(s.platform, o.source_status, false)
    into v_items, v_group
  from public.orders o join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id for update of o;
  if not found then
    raise no_data_found using message = 'Order was not found';
  end if;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise check_violation using message = 'Order is already packed';
  end if;
  if v_group not in ('unpaid', 'ready', 'arranged', 'failed') then
    raise check_violation using message = 'Order can no longer be corrected';
  end if;
  select k.item into v_line from wms_private.keyed_items(v_items) k where k.line_key = p_line_key;
  if v_line is null then
    raise no_data_found using message = 'Order line was not found';
  end if;
  if p_sku is not null and not exists (select 1 from public.master_products where sku = p_sku) then
    raise no_data_found using message = 'Correction product was not found';
  end if;

  if p_components is not null then
    if p_sku is null or not wms_private.is_bundle(p_sku) then
      raise check_violation using message = 'Only a bundle has contents';
    end if;
    if jsonb_typeof(p_components) <> 'array' or jsonb_array_length(p_components) not between 1 and 20 then
      raise check_violation using message = 'Bundle contents are not valid';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_components) as e(entry)
      where jsonb_typeof(entry) <> 'object' or coalesce(entry->>'quantity', '') !~ '^[1-9][0-9]{0,3}$'
    ) or (
      select count(*) <> count(distinct entry->>'sku') from jsonb_array_elements(p_components) as e(entry)
    ) then
      raise check_violation using message = 'Bundle contents are not valid';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_components) as e(entry)
      left join public.master_products m on m.sku = entry->>'sku'
      where m.sku is null
    ) then
      raise no_data_found using message = 'Correction product was not found';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_components) as e(entry) where wms_private.is_bundle(entry->>'sku')
    ) then
      raise check_violation using message = 'A bundle cannot contain another bundle';
    end if;
    -- Sama seperti isi paket di Produk Master: komponen adalah barang yang dikerjakan gudang.
    update public.master_products set process_in_warehouse = true
      where not process_in_warehouse and not supplied_by_seller
        and sku in (select entry->>'sku' from jsonb_array_elements(p_components) as e(entry));
    select jsonb_agg(jsonb_build_object('sku', entry->>'sku', 'quantity', (entry->>'quantity')::integer) order by n)
      into p_components
      from jsonb_array_elements(p_components) with ordinality as e(entry, n);
  end if;

  insert into public.order_item_corrections (
    order_id, line_key, original_sku, original_quantity, sku, quantity, components, reason, corrected_by
  ) values (
    p_order_id, p_line_key, v_line->>'sku', (v_line->>'quantity')::integer, p_sku, p_quantity, p_components, v_reason, (select auth.uid())
  );
  update public.orders set work_items = wms_private.apply_item_corrections(id, items) where id = p_order_id;
end;
$$;

-- Stok paket untuk seller dihitung dari barang gudang saja. Stok barang seller tidak dicatat WMS.
create or replace function public.get_seller_stock(p_search text default null, p_offset integer default 0)
returns table (sku text, display_name text, image_url text, available integer)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  ),
  free as (
    select v.sku, v.rak + v.finishing - coalesce(r.quantity, 0) as available
    from wms_private.pipeline_levels() v
    left join reserved r on r.sku = v.sku
  )
  select m.sku, m.display_name, m.image_url,
    coalesce(
      (select min(floor(cf.available::numeric / c.quantity))::integer
        from public.product_components c join free cf on cf.sku = c.component_sku
        join public.master_products cm on cm.sku = c.component_sku and not cm.supplied_by_seller
        where c.bundle_sku = m.sku),
      f.available
    )
  from public.master_products m
  join free f on f.sku = m.sku
  where (wms_private.is_seller() or wms_private.has_warehouse_access())
    and m.process_in_warehouse
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

drop function public.get_packing_queue(integer);
create function public.get_packing_queue(p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb, short_quantity integer,
  combined_orders jsonb, seller_items jsonb
)
language sql stable security definer set search_path = '' as $$
  with queue as materialized (
    select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform, o.work_items,
      jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
        'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.sku) as items,
      sum(a.quantity - a.from_rak)::integer as short_quantity
    from wms_private.pipeline_allocation() a
    join public.orders o on o.id = a.order_id
    join public.marketplace_stores s on s.id = o.store_id
    where wms_private.has_warehouse_access()
    group by o.id, s.id
    order by o.ordered_at, o.id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  )
  select q.id, q.external_order_id, q.ordered_at, q.source_status, q.display_name, q.platform,
    q.items, q.short_quantity, wms_private.combined_orders(q.id),
    wms_private.seller_items(q.id, q.work_items)
  from queue q
  order by q.ordered_at, q.id;
$$;

drop function public.find_packing_package(text);
create function public.find_packing_package(p_code text)
returns table (
  id uuid, external_order_id text, store_id uuid, store_name text, platform public.marketplace_platform,
  state text, packed_at timestamptz, packed_by_name text, buyer_message text,
  package_count integer, items jsonb, short_quantity integer, seller_items jsonb
)
language sql stable security definer set search_path = '' as $$
  with codes as (
    select distinct c.code
    from (select btrim(p_code) as raw) r
    cross join lateral (values (r.raw), (upper(r.raw))) as c(code)
    where wms_private.has_warehouse_access() and length(r.raw) between 4 and 100
  ),
  matched as (
    select o.id from public.orders o join codes c on o.external_order_id = c.code
    union
    select o.id from public.orders o join codes c
      on o.packages @> jsonb_build_array(jsonb_build_object('trackingNumber', c.code))
      or o.packages @> jsonb_build_array(jsonb_build_object('id', c.code))
  ),
  -- Pesanan lain di paket yang sama harus ikut dimasukkan.
  package as (
    select m.id from matched m
    union
    select (other->>'id')::uuid
    from matched m
    cross join lateral jsonb_array_elements(wms_private.combined_orders(m.id)) as c(other)
  ),
  allocation as materialized (
    select * from wms_private.pipeline_allocation() where exists (select 1 from package)
  )
  select o.id, o.external_order_id, s.id, s.display_name, s.platform,
    case
      when wms_private.order_status_group(s.platform, o.source_status, false) = 'cancelled' then 'cancelled'
      when k.order_id is not null then 'packed'
      when not wms_private.is_awaiting_packing(s.platform, o.source_status) then 'not_waiting'
      when lines.items is null then 'no_items'
      else 'waiting'
    end,
    k.packed_at, p.display_name, o.buyer_message,
    jsonb_array_length(o.packages), coalesce(lines.items, '[]'::jsonb), coalesce(lines.short_quantity, 0),
    wms_private.seller_items(o.id, o.work_items)
  from package
  join public.orders o on o.id = package.id
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  left join public.profiles p on p.id = k.packed_by
  left join lateral (
    select
      jsonb_agg(jsonb_build_object(
        'sku', l.sku, 'product', l.product, 'variant', l.variant, 'imageUrl', l.image_url,
        'quantity', l.quantity, 'short', coalesce(a.quantity - a.from_rak, 0),
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by l.sku) as items,
      sum(coalesce(a.quantity - a.from_rak, 0))::integer as short_quantity
    from wms_private.warehouse_lines(o.work_items) l
    left join allocation a on a.order_id = o.id and a.sku = l.sku
  ) lines on true
  order by o.ordered_at, o.id;
$$;

drop function public.get_order_detail(uuid);
create function public.get_order_detail(p_order_id uuid)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_name text, platform public.marketplace_platform, status_group text, packed_at timestamptz,
  ship_by timestamptz, due_status text, buyer_message text, shipping_service text, shipping_carrier text,
  packages jsonb, can_print boolean, can_correct boolean, lines jsonb, corrections jsonb, synced_at timestamptz,
  seller_items jsonb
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
        'sku', c.sku, 'quantity', c.quantity, 'components', c.components, 'reason', c.reason,
        'correctedBy', p.display_name, 'correctedAt', c.corrected_at
      ) order by c.id desc)
      from public.order_item_corrections c
      join public.profiles p on p.id = c.corrected_by
      where c.order_id = o.id
    ), '[]'::jsonb),
    o.synced_at,
    case when exists (select 1 from wms_private.warehouse_lines(o.work_items))
      then wms_private.seller_items(o.id, o.work_items) else '[]'::jsonb end
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group
  ) g
  where o.id = p_order_id and wms_private.has_warehouse_access();
$$;

-- Barang yang perlu dikirim seller ke gudang agar pesanannya bisa dipacking.
create function public.get_seller_goods(p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, ship_by timestamptz, due_status text,
  store_name text, platform public.marketplace_platform, items jsonb
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.ship_by,
    wms_private.due_status(o.ship_by, wms_private.order_status_group(s.platform, o.source_status, false), now()),
    s.display_name, s.platform, g.items
  from public.store_sellers ss
  join public.marketplace_stores s on s.id = ss.store_id
  join public.orders o on o.store_id = s.id
  cross join lateral (select wms_private.seller_items(o.id, o.work_items) as items) g
  where wms_private.is_seller() and ss.seller_id = (select auth.uid())
    and wms_private.is_awaiting_packing(s.platform, o.source_status)
    and not exists (select 1 from public.order_packings k where k.order_id = o.id)
    and exists (select 1 from jsonb_array_elements(g.items) i where i->>'receivedAt' is null)
    and exists (select 1 from wms_private.warehouse_lines(o.work_items))
  order by o.ship_by nulls last, o.ordered_at, o.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function
  wms_private.seller_lines(jsonb),
  wms_private.seller_items(uuid, jsonb),
  wms_private.check_seller_product(),
  public.set_seller_item_received(uuid, text, boolean),
  public.get_packing_queue(integer),
  public.find_packing_package(text),
  public.get_order_detail(uuid),
  public.get_seller_goods(integer)
  from public, anon, authenticated;
grant execute on function
  public.set_seller_item_received(uuid, text, boolean),
  public.get_packing_queue(integer),
  public.find_packing_package(text),
  public.get_order_detail(uuid),
  public.get_seller_goods(integer)
  to authenticated;

commit;
