-- WMS-030: seller menandai produknya sendiri dan mengusulkan isi paket campuran (ADR-026).
begin;

-- Kosong = produk gudang yang berlaku untuk semua toko. Terisi = paket atau barang milik satu toko.
alter table public.master_products add column seller_store_id uuid references public.marketplace_stores (id);
create index master_products_seller_store_idx on public.master_products (seller_store_id)
  where seller_store_id is not null;

create table public.seller_products (
  store_id uuid not null references public.marketplace_stores (id) on delete cascade,
  sku text not null check (sku = btrim(sku) and sku <> ''),
  marked_by uuid not null references public.profiles (id),
  marked_at timestamptz not null default now(),
  primary key (store_id, sku)
);

-- components: [{"sku": "...", "quantity": 1}] untuk barang gudang, [{"name": "...", "quantity": 1}] untuk barang seller.
create table public.bundle_proposals (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.marketplace_stores (id) on delete cascade,
  sku text not null check (sku = btrim(sku) and sku <> ''),
  product_name text not null,
  image_url text,
  components jsonb not null check (jsonb_typeof(components) = 'array'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  proposed_by uuid not null references public.profiles (id),
  proposed_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) between 1 and 500)
);
create unique index bundle_proposals_pending_idx on public.bundle_proposals (store_id, sku) where status = 'pending';
create index bundle_proposals_sku_idx on public.bundle_proposals (store_id, sku, proposed_at desc);

alter table public.seller_products enable row level security;
alter table public.bundle_proposals enable row level security;
revoke all on public.seller_products, public.bundle_proposals from public, anon, authenticated;
grant select on public.seller_products, public.bundle_proposals to authenticated;
create policy management_read_seller_products on public.seller_products
  for select to authenticated using (exists (
    select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')
  ));
create policy management_read_bundle_proposals on public.bundle_proposals
  for select to authenticated using (exists (
    select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')
  ));

create function wms_private.owns_store(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select wms_private.is_seller() and exists (
    select 1 from public.store_sellers where store_id = p_store_id and seller_id = (select auth.uid())
  );
$$;

-- SKU milik satu toko tidak berlaku untuk pesanan toko lain, walau tulisannya sama.
create function wms_private.in_store(p_seller_store_id uuid, p_item jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select p_seller_store_id is null or p_seller_store_id::text = p_item->>'storeId';
$$;

drop function wms_private.apply_item_corrections(uuid, jsonb);
create function wms_private.apply_item_corrections(p_order_id uuid, p_items jsonb, p_store_id uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with latest as (
    select distinct on (c.line_key) c.line_key, c.sku, c.quantity, c.components
    from public.order_item_corrections c
    where c.order_id = p_order_id
    order by c.line_key, c.id desc
  )
  select coalesce(jsonb_agg(
    (k.item - 'contents') || jsonb_build_object(
      'lineKey', k.line_key,
      'storeId', coalesce(p_store_id, (select o.store_id from public.orders o where o.id = p_order_id))
    )
    || case when c.sku is null then '{}'::jsonb else jsonb_build_object(
        'corrected', true, 'sku', c.sku, 'quantity', c.quantity,
        'originalSku', k.item->>'sku', 'originalQuantity', k.item->'quantity'
      ) end
    || case when c.components is null then '{}'::jsonb else jsonb_build_object('contents', c.components) end
    -- Nama, varian, dan foto marketplace tidak lagi menggambarkan barang setelah SKU diganti.
    || case when c.sku is null or c.sku = btrim(coalesce(k.item->>'sku', '')) then '{}'::jsonb else jsonb_build_object(
        'product', m.display_name, 'variant', null, 'imageUrl', m.image_url,
        'originalProduct', k.item->>'product', 'originalVariant', k.item->>'variant'
      ) end
    order by k.line_number
  ), '[]'::jsonb)
  from wms_private.keyed_items(p_items) k
  left join latest c on c.line_key = k.line_key
  left join public.master_products m on m.sku = c.sku;
$$;

create or replace function wms_private.set_order_work_items()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.work_items := wms_private.apply_item_corrections(new.id, new.items, new.store_id);
  return new;
end;
$$;
update public.orders set work_items = wms_private.apply_item_corrections(id, items, store_id);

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
    and wms_private.in_store(m.seller_store_id, item)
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

create or replace function wms_private.seller_lines(p_items jsonb)
returns table (
  item_key text, sku text, product text, variant text, image_url text, quantity integer, registered boolean
)
language sql stable security definer set search_path = '' as $$
  with lines as (
    select item, nullif(btrim(item->>'sku'), '') as sku, m.display_name, m.image_url,
      coalesce(m.process_in_warehouse, false) as in_warehouse, coalesce(m.supplied_by_seller, false) as registered
    from jsonb_array_elements(p_items) as l(item)
    left join public.master_products m on m.sku = btrim(item->>'sku')
      and wms_private.in_store(m.seller_store_id, item)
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

create or replace function wms_private.seller_items(p_order_id uuid, p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', l.item_key, 'sku', l.sku, 'product', l.product, 'variant', l.variant, 'imageUrl', l.image_url,
    'quantity', l.quantity, 'registered', l.registered or p.sku is not null,
    'receivedAt', case when r.quantity >= l.quantity then r.received_at end
  ) order by l.product, l.item_key), '[]'::jsonb)
  from wms_private.seller_lines(p_items) l
  left join public.order_seller_receipts r on r.order_id = p_order_id and r.item_key = l.item_key
  left join public.orders o on o.id = p_order_id
  left join public.seller_products p on p.store_id = o.store_id and p.sku = l.sku;
$$;

create or replace function wms_private.items_with_components(p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    l.item || coalesce((
      select jsonb_build_object('components', jsonb_agg(jsonb_build_object(
        'sku', c.sku, 'product', m.display_name, 'quantity', c.quantity
      ) order by m.display_name, c.sku))
      from (
        select e.sku, e.quantity
          from jsonb_to_recordset(l.item->'contents') as e(sku text, quantity integer)
        union all
        select b.component_sku, b.quantity * (l.item->>'quantity')::integer
          from public.product_components b
          join public.master_products bundle on bundle.sku = b.bundle_sku
            and wms_private.in_store(bundle.seller_store_id, l.item)
          where b.bundle_sku = btrim(l.item->>'sku') and l.item->'contents' is null
      ) c
      join public.master_products m on m.sku = c.sku
      having count(*) > 0
    ), '{}'::jsonb) order by l.line_number
  ), '[]'::jsonb)
  from jsonb_array_elements(p_items) with ordinality as l(item, line_number);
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
  if p_sku is not null and not exists (
    select 1 from public.master_products m join public.orders o on o.id = p_order_id
    where m.sku = p_sku and (m.seller_store_id is null or m.seller_store_id = o.store_id)
  ) then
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
    and (m.seller_store_id is null or wms_private.has_warehouse_access() or wms_private.owns_store(m.seller_store_id))
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

drop function public.list_unmatched_skus(uuid, text, integer);
create function public.list_unmatched_skus(
  p_store_id uuid default null, p_reason text default null, p_offset integer default 0
)
returns table (
  product_id uuid, product_name text, source_status text, image_url text,
  store_id uuid, store_name text, platform public.marketplace_platform,
  variants jsonb, total_variants bigint
)
language sql stable security invoker set search_path = '' as $$
  with master as materialized (
    select m.sku, m.seller_store_id, lower(regexp_replace(m.sku, '[^[:alnum:]]', '', 'g')) as plain
    from public.master_products m
  ),
  similar_sku as materialized (
    select plain, min(sku) as sku from master
    where plain <> '' and seller_store_id is null group by plain
  ),
  listed as materialized (
    select p.id, p.store_id, v.position, v.item, nullif(btrim(v.item->>'sku'), '') as sku
    from public.marketplace_catalog_products p
    cross join lateral jsonb_array_elements(p.variants) with ordinality as v(item, position)
    where p_store_id is null or p.store_id = p_store_id
  ),
  unmatched as (
    select l.id, l.position, l.item, l.sku, s.sku as suggested,
      case when l.sku is null then 'empty' when o.sku is not null then 'own' when b.sku is not null then 'proposed'
        when s.sku is not null then 'similar' else 'unknown' end as reason
    from listed l
    left join master m on m.sku = l.sku and (m.seller_store_id is null or m.seller_store_id = l.store_id)
    left join public.seller_products o on o.store_id = l.store_id and o.sku = l.sku
    left join public.bundle_proposals b on b.store_id = l.store_id and b.sku = l.sku and b.status = 'pending'
    left join similar_sku s on s.plain = lower(regexp_replace(l.sku, '[^[:alnum:]]', '', 'g'))
    where m.sku is null
  ),
  grouped as (
    select u.id, count(*) as quantity,
      jsonb_agg(jsonb_build_object(
        'id', u.item->>'id', 'name', u.item->>'name', 'sku', u.sku,
        'reason', u.reason, 'suggestedSku', u.suggested
      ) order by u.position) as variants
    from unmatched u
    where case when p_reason is null then u.reason not in ('own', 'proposed') else u.reason = p_reason end
    group by u.id
  )
  select p.id, p.display_name, p.source_status, p.images[1], s.id, s.display_name, s.platform,
    g.variants, (sum(g.quantity) over ())::bigint
  from grouped g
  join public.marketplace_catalog_products p on p.id = g.id
  join public.marketplace_stores s on s.id = p.store_id
  order by s.platform, s.display_name, s.id, p.display_name, p.id
  limit 21 offset greatest(coalesce(p_offset, 0), 0);
$$;

-- SKU di Produk Master untuk barang seller yang hanya dikenal dari namanya, unik per toko.
create function wms_private.seller_sku(p_store_id uuid, p_name text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(
    nullif(left(btrim(lower(regexp_replace(p_name, '[^[:alnum:]]+', '-', 'g')), '-'), 80), ''), 'barang'
  ) || '@' || left(md5(p_store_id::text), 6);
$$;

create function public.set_seller_products(p_store_id uuid, p_skus text[], p_own boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_skus text[];
begin
  if not (wms_private.owns_store(p_store_id) or wms_private.has_management_access()) then
    raise insufficient_privilege using message = 'Store access is required';
  end if;
  if coalesce(cardinality(p_skus), 0) not between 1 and 500 then
    raise check_violation using message = 'SKU list is not valid';
  end if;
  if not coalesce(p_own, false) then
    delete from public.seller_products where store_id = p_store_id and sku = any (p_skus);
    return;
  end if;
  -- Hanya SKU di katalog toko itu, dan bukan SKU gudang.
  select array_agg(distinct btrim(v->>'sku')) into v_skus
  from public.marketplace_catalog_products c, jsonb_array_elements(c.variants) v
  where c.store_id = p_store_id and btrim(v->>'sku') = any (p_skus) and btrim(v->>'sku') <> ''
    and not exists (
      select 1 from public.master_products m
      where m.sku = btrim(v->>'sku') and (m.seller_store_id is null or m.seller_store_id = p_store_id)
    );
  if v_skus is null then
    raise no_data_found using message = 'No product can be marked';
  end if;
  insert into public.seller_products (store_id, sku, marked_by)
    select p_store_id, s, (select auth.uid()) from unnest(v_skus) s
    on conflict do nothing;
  delete from public.bundle_proposals where store_id = p_store_id and sku = any (v_skus) and status = 'pending';
end;
$$;

create function public.propose_bundle(p_store_id uuid, p_sku text, p_components jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sku text := btrim(p_sku);
  v_name text;
  v_image text;
  v_components jsonb;
begin
  if not wms_private.owns_store(p_store_id) then
    raise insufficient_privilege using message = 'Store access is required';
  end if;
  select left(concat_ws(' · ', c.display_name, nullif(btrim(v->>'name'), '')), 500), coalesce(nullif(v->>'imageUrl', ''), c.images[1])
    into v_name, v_image
  from public.marketplace_catalog_products c, jsonb_array_elements(c.variants) v
  where c.store_id = p_store_id and btrim(v->>'sku') = v_sku and v_sku <> ''
  order by c.id limit 1;
  if v_name is null then
    raise no_data_found using message = 'Store product was not found';
  end if;
  if exists (select 1 from public.master_products where sku = v_sku and seller_store_id is distinct from p_store_id) then
    raise unique_violation using message = 'Bundle SKU is already used';
  end if;
  if p_components is null or jsonb_typeof(p_components) <> 'array' or jsonb_array_length(p_components) not between 1 and 20 then
    raise check_violation using message = 'Bundle contents are not valid';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_components) e
    where jsonb_typeof(e) <> 'object' or coalesce(e->>'quantity', '') !~ '^([1-9][0-9]?|100)$'
      or (nullif(btrim(e->>'sku'), '') is null) = (nullif(btrim(e->>'name'), '') is null)
      or char_length(e->>'name') > 200
  ) then
    raise check_violation using message = 'Bundle contents are not valid';
  end if;
  select jsonb_agg(case when nullif(btrim(e->>'sku'), '') is null
      then jsonb_build_object('name', btrim(e->>'name'), 'quantity', (e->>'quantity')::integer)
      else jsonb_build_object('sku', btrim(e->>'sku'), 'quantity', (e->>'quantity')::integer) end order by n)
    into v_components
    from jsonb_array_elements(p_components) with ordinality as x(e, n);
  if (select count(*) <> count(distinct coalesce('w:' || (e->>'sku'), 's:' || wms_private.seller_sku(p_store_id, e->>'name')))
      from jsonb_array_elements(v_components) e) then
    raise check_violation using message = 'Bundle contents are not valid';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_components) e where e ? 'sku') then
    raise check_violation using message = 'Bundle needs a warehouse product';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_components) e
    where e ? 'sku' and not wms_private.is_warehouse_piece(e->>'sku')
  ) then
    raise no_data_found using message = 'Warehouse product was not found';
  end if;

  insert into public.bundle_proposals (store_id, sku, product_name, image_url, components, proposed_by)
    values (p_store_id, v_sku, v_name, v_image, v_components, (select auth.uid()))
    on conflict (store_id, sku) where status = 'pending' do update
      set components = excluded.components, product_name = excluded.product_name, image_url = excluded.image_url,
        proposed_by = excluded.proposed_by, proposed_at = now();
  delete from public.seller_products where store_id = p_store_id and sku = v_sku;
end;
$$;

-- Barang satuan milik gudang yang boleh menjadi isi paket seller.
create function wms_private.is_warehouse_piece(p_sku text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.master_products
    where sku = p_sku and process_in_warehouse and seller_store_id is null
  ) and not wms_private.is_bundle(p_sku);
$$;

create function public.withdraw_bundle_proposal(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.bundle_proposals b
    where b.id = p_id and b.status = 'pending' and wms_private.owns_store(b.store_id);
  if not found then
    raise no_data_found using message = 'Proposal was not found';
  end if;
end;
$$;

create function public.review_bundle_proposal(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.bundle_proposals;
  v_note text := nullif(btrim(p_note), '');
  v_components jsonb;
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Product management access is required';
  end if;
  select * into v_proposal from public.bundle_proposals where id = p_id and status = 'pending' for update;
  if not found then
    raise no_data_found using message = 'Proposal was not found';
  end if;
  if not coalesce(p_approve, false) then
    if v_note is null or char_length(v_note) > 500 then
      raise check_violation using message = 'Rejection reason is required';
    end if;
  else
    -- Kunci yang sama dengan set_product_components.
    perform pg_advisory_xact_lock(840271, 2);
    insert into public.master_products (sku, display_name, image_url, process_in_warehouse, seller_store_id)
      values (v_proposal.sku, v_proposal.product_name, v_proposal.image_url, true, v_proposal.store_id)
      on conflict (sku) do nothing;
    if not exists (
      select 1 from public.master_products
      where sku = v_proposal.sku and seller_store_id = v_proposal.store_id and not supplied_by_seller
    ) then
      raise unique_violation using message = 'Bundle SKU is already used';
    end if;
    update public.master_products set process_in_warehouse = true
      where sku = v_proposal.sku and not process_in_warehouse;
    if exists (
      select 1 from jsonb_array_elements(v_proposal.components) e
      where e ? 'sku' and not wms_private.is_warehouse_piece(e->>'sku')
    ) then
      raise no_data_found using message = 'Warehouse product was not found';
    end if;
    insert into public.master_products (sku, display_name, supplied_by_seller, seller_store_id)
      select wms_private.seller_sku(v_proposal.store_id, e->>'name'), e->>'name', true, v_proposal.store_id
      from jsonb_array_elements(v_proposal.components) e where e ? 'name'
      on conflict (sku) do nothing;
    select jsonb_agg(jsonb_build_object(
        'sku', coalesce(e->>'sku', wms_private.seller_sku(v_proposal.store_id, e->>'name')),
        'quantity', (e->>'quantity')::integer
      )) into v_components
      from jsonb_array_elements(v_proposal.components) e;
    if exists (
      select 1 from jsonb_array_elements(v_proposal.components) e
      join public.master_products m on m.sku = wms_private.seller_sku(v_proposal.store_id, e->>'name')
      where e ? 'name' and not m.supplied_by_seller
    ) then
      raise unique_violation using message = 'Seller product SKU is already used';
    end if;
    perform public.set_product_components(v_proposal.sku, v_components);
  end if;
  update public.bundle_proposals
    set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = v_note
    where id = p_id;
end;
$$;

create function wms_private.proposal_components(p_components jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object(
    'sku', e->>'sku', 'name', coalesce(e->>'name', m.display_name, e->>'sku'), 'quantity', e->'quantity'
  ) order by n)
  from jsonb_array_elements(p_components) with ordinality as x(e, n)
  left join public.master_products m on m.sku = e->>'sku';
$$;

create function public.get_bundle_proposals()
returns table (
  id uuid, sku text, product_name text, image_url text, store_name text,
  platform public.marketplace_platform, seller_name text, proposed_at timestamptz,
  components jsonb, current_components jsonb
)
language sql stable security definer set search_path = '' as $$
  select b.id, b.sku, b.product_name, b.image_url, s.display_name, s.platform, p.display_name, b.proposed_at,
    wms_private.proposal_components(b.components),
    (select jsonb_agg(jsonb_build_object('name', m.display_name, 'quantity', c.quantity) order by m.display_name)
      from public.product_components c
      join public.master_products m on m.sku = c.component_sku
      join public.master_products owner on owner.sku = c.bundle_sku and owner.seller_store_id = b.store_id
      where c.bundle_sku = b.sku)
  from public.bundle_proposals b
  join public.marketplace_stores s on s.id = b.store_id
  join public.profiles p on p.id = b.proposed_by
  where b.status = 'pending' and wms_private.has_management_access()
  order by b.proposed_at, b.id;
$$;

create function public.find_warehouse_products(p_search text)
returns table (sku text, display_name text)
language sql stable security definer set search_path = '' as $$
  select m.sku, m.display_name
  from public.master_products m
  where (wms_private.is_seller() or wms_private.has_management_access())
    and nullif(btrim(p_search), '') is not null
    and wms_private.is_warehouse_piece(m.sku)
    and (
      strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 20;
$$;

-- Katalog toko milik seller beserta keadaan tiap varian. open = varian yang perlu ditentukan seller.
create function public.get_seller_catalog(p_view text default 'open', p_offset integer default 0)
returns table (
  product_id uuid, product_name text, image_url text, store_id uuid, store_name text,
  platform public.marketplace_platform, variants jsonb, total_variants bigint
)
language sql stable security definer set search_path = '' as $$
  with listed as materialized (
    select c.id, c.store_id, v.position, v.item, nullif(btrim(v.item->>'sku'), '') as sku
    from public.marketplace_catalog_products c
    join public.store_sellers ss on ss.store_id = c.store_id and ss.seller_id = (select auth.uid())
    cross join lateral jsonb_array_elements(c.variants) with ordinality as v(item, position)
    where wms_private.is_seller()
  ),
  similar_sku as materialized (
    select lower(regexp_replace(m.sku, '[^[:alnum:]]', '', 'g')) as plain, min(m.sku) as sku
    from public.master_products m where m.seller_store_id is null and m.process_in_warehouse
    group by 1
  ),
  stated as (
    select l.*, s.sku as suggested, b.id as proposal_id, b.review_note, b.components,
      m.seller_store_id is not null as own_bundle,
      case
        when l.sku is null then 'empty'
        when b.status = 'pending' then 'proposed'
        when m.sku is not null then 'warehouse'
        when o.sku is not null then 'own'
        when b.status = 'rejected' then 'rejected'
        when s.sku is not null then 'similar'
        else 'unknown'
      end as state
    from listed l
    left join public.master_products m on m.sku = l.sku
      and (m.seller_store_id is null or m.seller_store_id = l.store_id)
    left join public.seller_products o on o.store_id = l.store_id and o.sku = l.sku
    left join similar_sku s on s.plain <> '' and s.plain = lower(regexp_replace(l.sku, '[^[:alnum:]]', '', 'g'))
    left join lateral (
      select * from public.bundle_proposals x
      where x.store_id = l.store_id and x.sku = l.sku
      order by (x.status = 'pending') desc, x.proposed_at desc limit 1
    ) b on true
  ),
  grouped as (
    select t.id, count(*) as quantity,
      jsonb_agg(jsonb_build_object(
        'id', t.item->>'id', 'name', t.item->>'name', 'sku', t.sku, 'state', t.state,
        'suggestedSku', case when t.state = 'similar' then t.suggested end,
        'ownBundle', t.own_bundle, 'proposalId', case when t.state = 'proposed' then t.proposal_id end,
        'reviewNote', case when t.state in ('rejected', 'warehouse') then t.review_note end,
        'components', case when t.components is not null then wms_private.proposal_components(t.components) end
      ) order by t.position) as variants
    from stated t
    where case p_view
      when 'open' then t.state in ('empty', 'similar', 'unknown', 'rejected')
      when 'own' then t.state = 'own'
      when 'proposed' then t.state = 'proposed'
      else true end
    group by t.id
  )
  select c.id, c.display_name, c.images[1], s.id, s.display_name, s.platform,
    g.variants, (sum(g.quantity) over ())::bigint
  from grouped g
  join public.marketplace_catalog_products c on c.id = g.id
  join public.marketplace_stores s on s.id = c.store_id
  order by s.platform, s.display_name, s.id, c.display_name, c.id
  limit 21 offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function
  wms_private.owns_store(uuid),
  wms_private.in_store(uuid, jsonb),
  wms_private.apply_item_corrections(uuid, jsonb, uuid),
  wms_private.seller_sku(uuid, text),
  wms_private.is_warehouse_piece(text),
  wms_private.proposal_components(jsonb),
  public.set_seller_products(uuid, text[], boolean),
  public.propose_bundle(uuid, text, jsonb),
  public.withdraw_bundle_proposal(uuid),
  public.review_bundle_proposal(uuid, boolean, text),
  public.get_bundle_proposals(),
  public.find_warehouse_products(text),
  public.get_seller_catalog(text, integer),
  public.list_unmatched_skus(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function
  public.set_seller_products(uuid, text[], boolean),
  public.propose_bundle(uuid, text, jsonb),
  public.withdraw_bundle_proposal(uuid),
  public.review_bundle_proposal(uuid, boolean, text),
  public.get_bundle_proposals(),
  public.find_warehouse_products(text),
  public.get_seller_catalog(text, integer),
  public.list_unmatched_skus(uuid, text, integer)
  to authenticated;

commit;
