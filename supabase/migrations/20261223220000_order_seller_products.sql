-- WMS-031: produk seller langsung dipilih atau diketik saat mengubah isi paket satu pesanan (ADR-026).
begin;

create function wms_private.store_suffix(p_store_id uuid)
returns text language sql immutable set search_path = '' as $$
  select '@' || left(md5(p_store_id::text), 6);
$$;

-- Nama panjang diberi penanda agar dua barang dengan awalan sama tidak berbagi SKU.
create or replace function wms_private.seller_sku(p_store_id uuid, p_name text)
returns text language sql immutable set search_path = '' as $$
  select case when slug = '' then 'barang-' || left(md5(p_name), 8)
      when char_length(slug) > 80 then left(slug, 71) || '-' || left(md5(slug), 8)
      else slug end || wms_private.store_suffix(p_store_id)
  from (select btrim(lower(regexp_replace(p_name, '[^[:alnum:]]+', '-', 'g')), '-') as slug) n;
$$;

-- Nama dan foto produk yang ditandai seller, dibaca dari katalog tokonya.
create function wms_private.marked_products(p_store_id uuid)
returns table (sku text, display_name text, image_url text)
language sql stable security definer set search_path = '' as $$
  select distinct on (p.sku) p.sku,
    left(concat_ws(' · ', c.display_name, nullif(btrim(v->>'name'), '')), 500),
    coalesce(nullif(v->>'imageUrl', ''), c.images[1])
  from public.seller_products p
  join public.marketplace_catalog_products c on c.store_id = p.store_id
  cross join lateral jsonb_array_elements(c.variants) v
  where p.store_id = p_store_id and btrim(v->>'sku') = p.sku
  order by p.sku, c.id;
$$;

-- Mengubah {"sellerSku": "..."} dan {"name": "..."} menjadi SKU barang seller milik toko itu.
create function wms_private.resolve_seller_components(p_store_id uuid, p_components jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_entry jsonb;
  v_result jsonb := '[]'::jsonb;
  v_sku text;
  v_name text;
  v_image text;
begin
  for v_entry in select e from jsonb_array_elements(p_components) with ordinality as x(e, n) order by n loop
    if jsonb_typeof(v_entry) = 'object' and not v_entry ? 'sku' and (v_entry ? 'sellerSku' or v_entry ? 'name') then
      v_image := null;
      if v_entry ? 'sellerSku' then
        select m.sku || wms_private.store_suffix(p_store_id), m.display_name, m.image_url
          into v_sku, v_name, v_image
        from wms_private.marked_products(p_store_id) m where m.sku = v_entry->>'sellerSku';
        if not found then
          raise no_data_found using message = 'Seller product was not found';
        end if;
      else
        v_name := btrim(v_entry->>'name');
        if v_name is null or char_length(v_name) not between 1 and 200 then
          raise check_violation using message = 'Bundle contents are not valid';
        end if;
        v_sku := wms_private.seller_sku(p_store_id, v_name);
      end if;
      insert into public.master_products (sku, display_name, image_url, supplied_by_seller, seller_store_id)
        values (v_sku, v_name, v_image, true, p_store_id)
        on conflict (sku) do nothing;
      if not exists (
        select 1 from public.master_products
        where sku = v_sku and supplied_by_seller and seller_store_id = p_store_id
      ) then
        raise unique_violation using message = 'Seller product SKU is already used';
      end if;
      v_entry := jsonb_build_object('sku', v_sku, 'quantity', v_entry->'quantity');
    end if;
    v_result := v_result || jsonb_build_array(v_entry);
  end loop;
  return v_result;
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
  if p_sku is not null and not exists (
    select 1 from public.master_products m join public.orders o on o.id = p_order_id
    where m.sku = p_sku and (m.seller_store_id is null or m.seller_store_id = o.store_id)
  ) then
    raise no_data_found using message = 'Correction product was not found';
  end if;

  if p_components is not null and jsonb_typeof(p_components) = 'array' then
    p_components := wms_private.resolve_seller_components(
      (select o.store_id from public.orders o where o.id = p_order_id), p_components
    );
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
      left join public.master_products m on m.sku = entry->>'sku' and (
        m.seller_store_id is null
        or m.seller_store_id = (select o.store_id from public.orders o where o.id = p_order_id)
      )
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

-- Barang yang boleh mengisi paket di pesanan ini: barang gudang, dan barang seller dari toko yang sama.
create function public.find_order_products(p_order_id uuid, p_search text)
returns table (sku text, display_name text, kind text)
language sql stable security definer set search_path = '' as $$
  with target as (
    select o.store_id from public.orders o
    where o.id = p_order_id and wms_private.has_management_access() and nullif(btrim(p_search), '') is not null
  ),
  candidates as (
    select m.sku, m.display_name, case when m.supplied_by_seller then 'seller' else 'warehouse' end as kind
    from target t
    join public.master_products m on m.seller_store_id is null or m.seller_store_id = t.store_id
    where not wms_private.is_bundle(m.sku)
    union all
    select p.sku, p.display_name, 'marked'
    from target t cross join lateral wms_private.marked_products(t.store_id) p
    where not exists (
      select 1 from public.master_products m where m.sku = p.sku || wms_private.store_suffix(t.store_id)
    )
  )
  select c.sku, c.display_name, c.kind from candidates c
  where strpos(lower(c.sku), lower(btrim(p_search))) > 0
    or strpos(lower(c.display_name), lower(btrim(p_search))) > 0
  order by c.display_name, c.sku
  limit 20;
$$;

revoke all on function
  wms_private.store_suffix(uuid),
  wms_private.marked_products(uuid),
  wms_private.resolve_seller_components(uuid, jsonb),
  public.find_order_products(uuid, text)
  from public, anon, authenticated;
grant execute on function public.find_order_products(uuid, text) to authenticated;

commit;
