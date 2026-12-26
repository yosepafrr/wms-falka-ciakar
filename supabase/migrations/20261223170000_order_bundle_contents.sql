-- WMS-028: isi paket khusus untuk satu pesanan, misalnya celana nomor 35 pada setelan L (ADR-024).
begin;

-- Isi seluruh baris pesanan, sudah dikali jumlah paket: [{"sku": "...", "quantity": 1}]. Kosong = isi dari Produk Master.
alter table public.order_item_corrections add column components jsonb,
  add constraint order_item_corrections_components_check
    check (components is null or (sku is not null and jsonb_typeof(components) = 'array'));

create or replace function wms_private.apply_item_corrections(p_order_id uuid, p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  with latest as (
    select distinct on (c.line_key) c.line_key, c.sku, c.quantity, c.components
    from public.order_item_corrections c
    where c.order_id = p_order_id
    order by c.line_key, c.id desc
  )
  select coalesce(jsonb_agg(
    (k.item - 'contents') || jsonb_build_object('lineKey', k.line_key)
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
  join public.master_products p on p.sku = c.sku
  where item->>'quantity' ~ '^[1-9][0-9]{0,6}$'
  group by p.sku;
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
          where b.bundle_sku = btrim(l.item->>'sku') and l.item->'contents' is null
      ) c
      join public.master_products m on m.sku = c.sku
      having count(*) > 0
    ), '{}'::jsonb) order by l.line_number
  ), '[]'::jsonb)
  from jsonb_array_elements(p_items) with ordinality as l(item, line_number);
$$;

-- p_sku dan p_quantity kosong = kembalikan baris ke data marketplace. p_components kosong = isi paket dari Produk Master.
drop function public.correct_order_item(uuid, text, text, text, integer);
create function public.correct_order_item(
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
      where not process_in_warehouse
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

revoke all on function public.correct_order_item(uuid, text, text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.correct_order_item(uuid, text, text, text, integer, jsonb) to authenticated;

create or replace function public.get_order_detail(p_order_id uuid)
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
        'sku', c.sku, 'quantity', c.quantity, 'components', c.components, 'reason', c.reason,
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

commit;
