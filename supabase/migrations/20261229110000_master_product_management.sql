begin;

-- Pertahankan relasi gudang saat SKU master diganti. Penghapusan tetap dibatasi FK.
alter table public.stock_levels
  drop constraint stock_levels_sku_fkey,
  add constraint stock_levels_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;
alter table public.stock_movements
  drop constraint stock_movements_sku_fkey,
  add constraint stock_movements_sku_fkey foreign key (sku)
    references public.stock_levels (sku) on update cascade;
alter table public.production_levels
  drop constraint production_levels_sku_fkey,
  add constraint production_levels_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;
alter table public.production_movements
  drop constraint production_movements_sku_fkey,
  add constraint production_movements_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;
alter table public.product_components
  drop constraint product_components_bundle_sku_fkey,
  add constraint product_components_bundle_sku_fkey foreign key (bundle_sku)
    references public.master_products (sku) on update cascade;
alter table public.product_components
  drop constraint product_components_component_sku_fkey,
  add constraint product_components_component_sku_fkey foreign key (component_sku)
    references public.master_products (sku) on update cascade;
alter table public.order_item_corrections
  drop constraint order_item_corrections_sku_fkey,
  add constraint order_item_corrections_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;
alter table public.print_sheet_cuts
  drop constraint print_sheet_cuts_sku_fkey,
  add constraint print_sheet_cuts_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;
alter table public.print_sheet_checks
  drop constraint print_sheet_checks_sku_fkey,
  add constraint print_sheet_checks_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;
alter table public.sewer_levels
  drop constraint sewer_levels_sku_fkey,
  add constraint sewer_levels_sku_fkey foreign key (sku)
    references public.master_products (sku) on update cascade;

grant delete on public.master_products to authenticated;

-- Isi paket hasil koreksi tersimpan sebagai JSON, di luar jangkauan FK.
create function wms_private.protect_master_sku()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.sku = new.sku then return new; end if;
  if exists (select 1 from public.order_item_corrections c
    where c.components @> jsonb_build_array(jsonb_build_object('sku', old.sku))) then
    raise foreign_key_violation using message = 'SKU used in an order bundle correction';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function wms_private.protect_master_sku() from public, anon, authenticated;
create trigger protect_master_sku before update of sku or delete on public.master_products
  for each row execute function wms_private.protect_master_sku();

-- Perbarui proyeksi hasil koreksi setelah FK mengikuti SKU baru.
create function wms_private.refresh_corrected_items()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.orders o
    set work_items = wms_private.apply_item_corrections(o.id, o.items, o.store_id)
    where exists (select 1 from public.order_item_corrections c
      where c.order_id = o.id and c.sku = new.sku);
  return new;
end;
$$;
revoke all on function wms_private.refresh_corrected_items() from public, anon, authenticated;
create trigger refresh_corrected_items after update of sku on public.master_products
  for each row when (old.sku is distinct from new.sku)
  execute function wms_private.refresh_corrected_items();

-- Simpan perubahan SKU dan isi paket dalam satu transaksi, menggunakan RLS Produk Master.
create function public.save_master_product(
  p_original_sku text, p_sku text, p_display_name text, p_image_url text,
  p_process_in_warehouse boolean, p_supplied_by_seller boolean, p_components jsonb
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_original_sku is null then
    insert into public.master_products (sku, display_name, image_url, process_in_warehouse, supplied_by_seller)
    values (p_sku, p_display_name, p_image_url, p_process_in_warehouse, p_supplied_by_seller);
  else
    update public.master_products
      set sku = p_sku, display_name = p_display_name, image_url = p_image_url,
        process_in_warehouse = p_process_in_warehouse, supplied_by_seller = p_supplied_by_seller
      where sku = p_original_sku;
    if not found then raise no_data_found; end if;
  end if;
  if p_components is not null then
    perform public.set_product_components(p_sku, p_components);
  end if;
end;
$$;
revoke all on function public.save_master_product(text, text, text, text, boolean, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_master_product(text, text, text, text, boolean, boolean, jsonb)
  to authenticated;

create function wms_private.warehouse_order_items(p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(item order by line_number)
  from jsonb_array_elements(p_items) with ordinality as lines(item, line_number)
  join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
    and wms_private.in_store(m.seller_store_id, item);
$$;
revoke all on function wms_private.warehouse_order_items(jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION wms_private.order_feed_filtered(p_platform text, p_store_id uuid, p_search text, p_warehouse_only boolean)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_id uuid, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, buyer_message text, shipping_service text, shipping_carrier text, packages jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    case when p_warehouse_only then eligible.items else o.work_items end,
    s.id, s.display_name, s.platform,
    wms_private.order_display_group(o.id, wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null)),
    k.packed_at, o.ship_by, o.buyer_message, o.shipping_service, o.shipping_carrier, o.packages
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (select wms_private.warehouse_order_items(o.work_items) as items) eligible
  where wms_private.has_warehouse_access()
    and (not p_warehouse_only or eligible.items is not null)
    and (coalesce(p_platform, 'all') = 'all' or s.platform::text = p_platform)
    and (p_store_id is null or s.id = p_store_id)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(o.external_order_id), lower(btrim(p_search))) > 0
      or strpos(lower((case when p_warehouse_only then eligible.items else o.work_items end)::text), lower(btrim(p_search))) > 0
      or strpos(lower(o.packages::text), lower(btrim(p_search))) > 0
    );
$function$;

-- Pertahankan pemanggilan lama untuk alur selain Daftar Pesanan.
CREATE FUNCTION public.get_order_detail(p_order_id uuid, p_warehouse_only boolean)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, due_status text, buyer_message text, shipping_service text, shipping_carrier text, packages jsonb, can_print boolean, can_correct boolean, lines jsonb, corrections jsonb, synced_at timestamp with time zone, seller_items jsonb, cancel_by timestamp with time zone, cancel_requested boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    wms_private.items_with_components(visible.items),
    s.display_name, s.platform, wms_private.order_display_group(o.id, g.status_group), k.packed_at,
    o.ship_by, wms_private.due_status(o.ship_by, g.status_group, now()),
    o.buyer_message, o.shipping_service, o.shipping_carrier,
    wms_private.packages_with_prints(o.id, o.packages),
    wms_private.order_status_group(s.platform, o.source_status, false) = 'arranged',
    wms_private.has_warehouse_access() and k.order_id is null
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
      where c.order_id = o.id and (not p_warehouse_only or exists (
        select 1 from jsonb_array_elements(visible.items) i where i->>'lineKey' = c.line_key
      ))
    ), '[]'::jsonb),
    o.synced_at,
    case when not p_warehouse_only and exists (select 1 from wms_private.warehouse_lines(o.work_items))
      then wms_private.seller_items(o.id, o.work_items) else '[]'::jsonb end,
    case when g.status_group in ('ready', 'arranged', 'packed') then o.cancel_by end,
    wms_private.cancel_requested(o.id, g.status_group)
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group
  ) g
  cross join lateral (
    select case when p_warehouse_only then wms_private.warehouse_order_items(o.work_items)
      else o.work_items end as items
  ) visible
  where o.id = p_order_id and visible.items is not null and wms_private.has_warehouse_access();
$function$;
revoke all on function public.get_order_detail(uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_order_detail(uuid, boolean) to authenticated;

drop function public.list_marketplace_catalog(uuid, text, integer);
create function public.list_marketplace_catalog(p_store_id uuid, p_search text default '', p_offset integer default 0)
returns table(id uuid, display_name text, source_status text, image_url text, variant_count integer, synced_at timestamptz, master_count integer)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.display_name, p.source_status, p.images[1], jsonb_array_length(p.variants), p.synced_at,
    (select count(*)::integer from jsonb_array_elements(p.variants) v
      join public.master_products m on m.sku = btrim(v->>'sku')
        and (m.seller_store_id is null or m.seller_store_id = p.store_id))
  from public.marketplace_catalog_products p
  where p.store_id = p_store_id and (
    p_search = '' or strpos(lower(p.display_name), lower(p_search)) > 0 or exists (
      select 1 from jsonb_array_elements(p.variants) v where strpos(lower(v->>'sku'), lower(p_search)) > 0
    )
  ) order by p.display_name, p.id limit 21 offset greatest(p_offset, 0);
$$;
revoke all on function public.list_marketplace_catalog(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_marketplace_catalog(uuid, text, integer) to authenticated;

create function public.get_catalog_master_skus(p_product_id uuid)
returns setof text language sql stable security invoker set search_path = '' as $$
  select distinct m.sku
  from public.marketplace_catalog_products p
  cross join lateral jsonb_array_elements(p.variants) v
  join public.master_products m on m.sku = btrim(v->>'sku')
    and (m.seller_store_id is null or m.seller_store_id = p.store_id)
  where p.id = p_product_id;
$$;
revoke all on function public.get_catalog_master_skus(uuid) from public, anon, authenticated;
grant execute on function public.get_catalog_master_skus(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
