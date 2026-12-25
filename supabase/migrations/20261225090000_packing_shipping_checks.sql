begin;

-- Status pengiriman mengikuti kelompok marketplace yang juga dipakai Daftar Pesanan.
-- Cetak paket gabungan berlaku untuk seluruh pesanan dalam toko yang sama.
create function wms_private.packing_shipping(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when s.platform = 'manual' then null else jsonb_build_object(
    'arranged', wms_private.order_status_group(s.platform, o.source_status, false) = 'arranged',
    'printed', jsonb_array_length(o.packages) > 0 and not exists (
      select 1 from jsonb_array_elements(wms_private.packages_with_prints(o.id, o.packages)) p
      where coalesce((p->>'printCount')::integer, 0) = 0
    )
  ) end
  from public.orders o join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id;
$$;

-- Kesiapan barang tetap dipakai untuk alokasi stok dan prioritas.
create function wms_private.packing_queue_status()
returns table (order_id uuid, ordered_at timestamptz, ready boolean, shipping jsonb)
language sql stable security definer set search_path = '' as $$
  with checked as materialized (
    select r.*, wms_private.packing_shipping(r.order_id) as shipping
    from wms_private.packing_readiness() r
    where wms_private.has_warehouse_access()
  )
  select c.order_id, c.ordered_at, c.ready and (
    c.shipping is null or ((c.shipping->>'arranged')::boolean and (c.shipping->>'printed')::boolean)
  ), c.shipping
  from checked c;
$$;

create or replace function public.get_packing_counts()
returns table (ready integer, not_ready integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where r.ready)::integer, count(*) filter (where not r.ready)::integer
  from wms_private.packing_queue_status() r;
$$;

CREATE OR REPLACE FUNCTION public.pack_order(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_platform public.marketplace_platform;
  v_status text;
  v_items jsonb;
  v_shipping jsonb;
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  select s.platform, o.source_status, o.work_items
    into v_platform, v_status, v_items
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
  if exists (select 1 from public.manual_orders m where m.order_id = p_order_id and m.delivery_method is null) then
    raise check_violation using message = 'Delivery method is not chosen';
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

  if v_platform <> 'manual' then
    v_shipping := wms_private.packing_shipping(p_order_id);
    if (v_shipping->>'arranged')::boolean is not true then
      raise check_violation using message = 'Shipment is not arranged';
    end if;
    if (v_shipping->>'printed')::boolean is not true then
      raise check_violation using message = 'Shipping labels are not printed';
    end if;
  end if;

  for v_line in select l.sku, l.quantity from wms_private.warehouse_lines(v_items) l order by l.sku loop
    insert into public.stock_levels (sku) values (v_line.sku) on conflict do nothing;
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
    -- Giliran stok, termasuk pesanan yang didahulukan, dihitung di satu tempat.
    if coalesce((
      select a.from_rak from wms_private.pipeline_allocation() a where a.order_id = p_order_id and a.sku = v_line.sku
    ), 0) < v_line.quantity then
      raise check_violation using message = format('Stock is not enough for SKU %s', v_line.sku);
    end if;

    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
    values (v_line.sku, 'pack', -v_line.quantity, v_on_hand - v_line.quantity, (select auth.uid()), p_order_id);
    update public.stock_levels l set on_hand = v_on_hand - v_line.quantity, updated_at = now()
    where l.sku = v_line.sku;
  end loop;

  insert into public.order_packings (order_id, packed_by) values (p_order_id, (select auth.uid()));
end;
$function$;

drop function public.get_packing_queue(integer, text);
CREATE OR REPLACE FUNCTION public.get_packing_queue(p_offset integer DEFAULT 0, p_view text DEFAULT 'all'::text)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, store_name text, platform marketplace_platform, items jsonb, short_quantity integer, store_id uuid, combined_orders jsonb, seller_items jsonb, ready boolean, ship_by timestamp with time zone, due_status text, priorities jsonb, cancel_requested boolean, delivery jsonb, shipping jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with queue as materialized (
    select r.order_id, r.ready, r.shipping
    from wms_private.packing_queue_status() r
    where wms_private.has_warehouse_access()
      and case p_view when 'ready' then r.ready when 'not_ready' then not r.ready else true end
    order by r.ordered_at, r.order_id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  ),
  lines as materialized (
    select a.order_id,
      jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
        'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.sku) as items,
      sum(a.quantity - a.from_rak)::integer as short_quantity
    from wms_private.pipeline_allocation() a
    where a.order_id in (select q.order_id from queue q)
    group by a.order_id
  )
  select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform,
    l.items, l.short_quantity, o.store_id, wms_private.combined_orders(o.id),
    wms_private.seller_items(o.id, o.work_items), q.ready, o.ship_by,
    wms_private.due_status(o.ship_by, wms_private.order_status_group(s.platform, o.source_status, false), now()),
    wms_private.order_priority_notes(o.id), o.cancel_requested, wms_private.manual_delivery(o.id), q.shipping
  from queue q
  join lines l on l.order_id = q.order_id
  join public.orders o on o.id = q.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ordered_at, o.id;
$function$;

drop function public.find_packing_package(text);
CREATE OR REPLACE FUNCTION public.find_packing_package(p_code text)
 RETURNS TABLE(id uuid, external_order_id text, store_id uuid, store_name text, platform marketplace_platform, state text, packed_at timestamp with time zone, packed_by_name text, buyer_message text, package_count integer, items jsonb, short_quantity integer, seller_items jsonb, cancel_requested boolean, delivery jsonb, shipping jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    wms_private.seller_items(o.id, o.work_items),
    wms_private.cancel_requested(o.id, wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null)),
    wms_private.manual_delivery(o.id), wms_private.packing_shipping(o.id)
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
$function$;

revoke all on function wms_private.packing_shipping(uuid), wms_private.packing_queue_status(),
  public.get_packing_queue(integer, text), public.find_packing_package(text)
  from public, anon, authenticated;
grant execute on function public.get_packing_queue(integer, text), public.find_packing_package(text)
  to authenticated;

commit;
