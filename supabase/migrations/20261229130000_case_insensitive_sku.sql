begin;

-- Satu SKU master per varian. Pertahankan teks asli di pesanan dan katalog.
create unique index master_products_sku_lower_key on public.master_products (lower(sku));

create or replace function wms_private.warehouse_order_items(p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(item order by line_number)
  from jsonb_array_elements(p_items) with ordinality as lines(item, line_number)
  join public.master_products m on lower(m.sku) = lower(btrim(item->>'sku')) and m.process_in_warehouse
    and wms_private.in_store(m.seller_store_id, item);
$$;

create or replace function public.list_marketplace_catalog(p_store_id uuid, p_search text default '', p_offset integer default 0)
returns table(id uuid, display_name text, source_status text, image_url text, variant_count integer, synced_at timestamptz, master_count integer)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.display_name, p.source_status, p.images[1], jsonb_array_length(p.variants), p.synced_at,
    (select count(*)::integer from jsonb_array_elements(p.variants) v
      join public.master_products m on lower(m.sku) = lower(btrim(v->>'sku'))
        and (m.seller_store_id is null or m.seller_store_id = p.store_id))
  from public.marketplace_catalog_products p
  where p.store_id = p_store_id and (
    p_search = '' or strpos(lower(p.display_name), lower(p_search)) > 0 or exists (
      select 1 from jsonb_array_elements(p.variants) v where strpos(lower(v->>'sku'), lower(p_search)) > 0
    )
  ) order by p.display_name, p.id limit 21 offset greatest(p_offset, 0);
$$;

create or replace function public.get_catalog_master_skus(p_product_id uuid)
returns setof text language sql stable security invoker set search_path = '' as $$
  -- Kembalikan ejaan varian untuk penanda katalog, termasuk klien lama.
  select distinct btrim(v->>'sku')
  from public.marketplace_catalog_products p
  cross join lateral jsonb_array_elements(p.variants) v
  join public.master_products m on lower(m.sku) = lower(btrim(v->>'sku'))
    and (m.seller_store_id is null or m.seller_store_id = p.store_id)
  where p.id = p_product_id;
$$;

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
  join public.master_products m on lower(m.sku) = lower(btrim(item->>'sku')) and m.process_in_warehouse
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
    select item, coalesce(m.sku, nullif(btrim(item->>'sku'), '')) as sku, m.display_name, m.image_url,
      coalesce(m.process_in_warehouse, false) as in_warehouse, coalesce(m.supplied_by_seller, false) as registered
    from jsonb_array_elements(p_items) as l(item)
    left join public.master_products m on lower(m.sku) = lower(btrim(item->>'sku'))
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
          where lower(b.bundle_sku) = lower(btrim(l.item->>'sku')) and l.item->'contents' is null
      ) c
      join public.master_products m on m.sku = c.sku
      having count(*) > 0
    ), '{}'::jsonb) order by l.line_number
  ), '[]'::jsonb)
  from jsonb_array_elements(p_items) with ordinality as l(item, line_number);
$$;

create or replace function public.list_unmatched_skus(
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
    left join master m on lower(m.sku) = lower(l.sku) and (m.seller_store_id is null or m.seller_store_id = l.store_id)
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

create or replace function public.get_seller_catalog(p_view text default 'open', p_offset integer default 0)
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
    left join public.master_products m on lower(m.sku) = lower(l.sku)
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

create or replace function public.set_seller_products(p_store_id uuid, p_skus text[], p_own boolean)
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
      where lower(m.sku) = lower(btrim(v->>'sku')) and (m.seller_store_id is null or m.seller_store_id = p_store_id)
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

create or replace function public.propose_bundle(p_store_id uuid, p_sku text, p_components jsonb)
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
  if exists (select 1 from public.master_products where lower(sku) = lower(v_sku) and seller_store_id is distinct from p_store_id) then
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

create or replace function wms_private.apply_item_corrections(p_order_id uuid, p_items jsonb, p_store_id uuid default null)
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
    || case when c.sku is null or lower(c.sku) = lower(btrim(coalesce(k.item->>'sku', ''))) then '{}'::jsonb else jsonb_build_object(
        'product', m.display_name, 'variant', null, 'imageUrl', m.image_url,
        'originalProduct', k.item->>'product', 'originalVariant', k.item->>'variant'
      ) end
    order by k.line_number
  ), '[]'::jsonb)
  from wms_private.keyed_items(p_items) k
  left join latest c on c.line_key = k.line_key
  left join public.master_products m on m.sku = c.sku;
$$;

create or replace function wms_private.seller_items(p_order_id uuid, p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', l.item_key, 'sku', regexp_replace(l.sku, wms_private.store_suffix(o.store_id) || '$', ''), 'product', l.product, 'variant', l.variant, 'imageUrl', l.image_url,
    'quantity', l.quantity, 'registered', l.registered or p.sku is not null,
    'receivedAt', case when r.quantity >= l.quantity then r.received_at end
  ) order by l.product, l.item_key), '[]'::jsonb)
  from wms_private.seller_lines(p_items) l
  left join public.order_seller_receipts r on r.order_id = p_order_id and r.item_key = l.item_key
  left join public.orders o on o.id = p_order_id
  left join public.seller_products p on p.store_id = o.store_id and p.sku = l.sku;
$$;

create or replace function public.get_warehouse_orders(
  p_before_ordered_at timestamptz default null,
  p_before_id uuid default null
)
returns table (id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb, store_name text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status, eligible.items, s.display_name
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (
    select jsonb_agg(item order by line_number) as items
    from jsonb_array_elements(o.items) with ordinality as lines(item, line_number)
    join public.master_products m on lower(m.sku) = lower(btrim(item->>'sku')) and m.process_in_warehouse
      and (m.seller_store_id is null or m.seller_store_id = o.store_id)
  ) eligible
  where exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('warehouse_admin', 'owner', 'super_admin'))
    and eligible.items is not null
    and (p_before_ordered_at is null or (o.ordered_at, o.id) < (p_before_ordered_at, p_before_id))
  order by o.ordered_at desc, o.id desc
  limit 21;
$$;

notify pgrst, 'reload schema';
commit;
