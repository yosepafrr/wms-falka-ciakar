-- WMS-044: pesanan manual memakai alur stok, produksi, dan packing yang sama dengan pesanan marketplace.
begin;

CREATE OR REPLACE FUNCTION wms_private.order_status_group(p_platform marketplace_platform, p_status text, p_packed boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_platform = 'shopee' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'READY_TO_SHIP' then case when p_packed then 'packed' else 'ready' end
      when 'PROCESSED' then case when p_packed then 'packed' else 'arranged' end
      when 'RETRY_SHIP' then 'failed'
      when 'SHIPPED' then 'shipped'
      when 'TO_CONFIRM_RECEIVE' then 'shipped'
      when 'COMPLETED' then 'completed'
      when 'IN_CANCEL' then 'cancelled'
      when 'CANCELLED' then 'cancelled'
      when 'TO_RETURN' then 'returned'
      else 'other'
    end
    when p_platform = 'tiktok' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'ON_HOLD' then 'unpaid'
      when 'AWAITING_SHIPMENT' then case when p_packed then 'packed' else 'ready' end
      when 'PARTIALLY_SHIPPING' then case when p_packed then 'packed' else 'arranged' end
      when 'AWAITING_COLLECTION' then case when p_packed then 'packed' else 'arranged' end
      when 'IN_TRANSIT' then 'shipped'
      when 'DELIVERED' then 'completed'
      when 'COMPLETED' then 'completed'
      when 'CANCELLED' then 'cancelled'
      else 'other'
    end
    when p_platform = 'manual' then case p_status
      when 'READY' then case when p_packed then 'packed' else 'ready' end
      when 'COMPLETED' then 'completed'
      when 'CANCELLED' then 'cancelled'
      else 'other'
    end
    else 'other'
  end;
$function$;

CREATE OR REPLACE FUNCTION wms_private.is_awaiting_packing(p_platform marketplace_platform, p_status text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_platform
    when 'shopee' then p_status in ('READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP')
    when 'tiktok' then p_status in ('AWAITING_SHIPMENT', 'PARTIALLY_SHIPPING', 'AWAITING_COLLECTION')
    when 'manual' then p_status = 'READY'
    else false
  end;
$function$;

CREATE OR REPLACE FUNCTION wms_private.record_marketplace_products_from_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Barang pesanan manual sudah berasal dari Produk Master.
  if exists (select 1 from public.marketplace_stores where id = new.store_id and platform = 'manual') then return new; end if;
  perform wms_private.record_marketplace_products(new.store_id, new.items, new.synced_at);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.unpack_order(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  if exists (select 1 from public.order_returns where order_id = p_order_id and cancelled_at is null) then
    raise check_violation using message = 'Order already has returned goods';
  end if;
  if exists (
    select 1 from public.orders o join public.marketplace_stores s on s.id = o.store_id
    where o.id = p_order_id and s.platform = 'manual' and o.source_status <> 'READY'
  ) then
    raise check_violation using message = 'Manual order is already handed over';
  end if;
  delete from public.order_packings where order_id = p_order_id;
  if not found then
    raise no_data_found using message = 'Packing was not found';
  end if;

  for v_line in
    select sm.sku, (-sum(sm.quantity_delta))::integer as quantity
    from public.stock_movements sm
    where sm.order_id = p_order_id
    group by sm.sku
    having -sum(sm.quantity_delta) > 0
    order by sm.sku
  loop
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
    values (v_line.sku, 'unpack', v_line.quantity, v_on_hand + v_line.quantity, (select auth.uid()), p_order_id);
    update public.stock_levels l set on_hand = v_on_hand + v_line.quantity, updated_at = now()
    where l.sku = v_line.sku;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_store_sellers()
 RETURNS TABLE(store_id uuid, platform marketplace_platform, display_name text, external_shop_id text, seller_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not wms_private.is_super_admin() then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  return query
    select s.id, s.platform, s.display_name, s.external_shop_id, ss.seller_id
    from public.marketplace_stores s
    left join public.store_sellers ss on ss.store_id = s.id
    where s.platform <> 'manual'
    order by s.platform, s.display_name, s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_store_seller(p_store_id uuid, p_seller_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not wms_private.is_super_admin() then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  if not exists (select 1 from public.marketplace_stores where id = p_store_id and platform <> 'manual') then
    raise no_data_found using message = 'Store was not found';
  end if;
  if p_seller_id is null then
    delete from public.store_sellers where store_id = p_store_id;
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_seller_id and role = 'seller') then
    raise check_violation using message = 'Account is not a seller';
  end if;
  insert into public.store_sellers (store_id, seller_id) values (p_store_id, p_seller_id)
  on conflict (store_id) do update set seller_id = excluded.seller_id, assigned_at = now();
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_store_shipping(p_store_id uuid, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Management access is required';
  end if;
  if not exists (select 1 from public.marketplace_stores where id = p_store_id and platform <> 'manual') then
    raise no_data_found using message = 'Marketplace store was not found';
  end if;
  insert into public.store_shipping_permissions (store_id, enabled, changed_by)
    values (p_store_id, p_enabled, (select auth.uid()));
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with feed as materialized (
    select f.* from wms_private.order_feed_filtered('all', null, null, false) f
  ),
  board as materialized (
    select b.* from public.get_production_board() b
  ),
  short as (
    select b.sku, b.display_name, b.demand - b.rak as quantity from board b where b.demand > b.rak
  ),
  days as (
    select generate_series(0, 6) as ago, (now() at time zone 'Asia/Jakarta')::date as today
  )
  select jsonb_build_object(
    'stages', (
      select jsonb_build_object(
        'ready', count(*) filter (where f.status_group = 'ready'),
        'arranged', count(*) filter (where f.status_group = 'arranged'),
        'packed', count(*) filter (where f.status_group = 'packed')
      ) from feed f
    ),
    'attention', (
      select jsonb_object_agg(a.kind, (
        select count(*) from feed f where wms_private.matches_attention(
          a.kind, f.id, f.status_group, f.platform, f.source_status, f.ship_by, f.buyer_message, f.packages
        )
      )) from unnest(array['cancel_request', 'overdue', 'today', 'unprinted', 'message']) as a(kind)
    ),
    'production', (
      select jsonb_build_object(
        'cut', coalesce(sum(b.to_cut), 0), 'sew', coalesce(sum(b.cut - b.surplus_cut), 0),
        'sewing', coalesce(sum(b.sewing), 0), 'finishing', coalesce(sum(b.finishing), 0)
      ) from board b
    ),
    'shortageTotal', (select count(*) from short),
    'shortages', coalesce((
      select jsonb_agg(jsonb_build_object('sku', t.sku, 'product', t.display_name, 'quantity', t.quantity)
        order by t.quantity desc, t.display_name, t.sku)
      from (select * from short order by quantity desc, display_name, sku limit 5) t
    ), '[]'::jsonb),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'date', d.today - d.ago, 'shopee', c.shopee, 'tiktok', c.tiktok, 'manual', c.manual
      ) order by d.ago desc)
      from days d
      cross join lateral (
        select count(*) filter (where f.platform = 'shopee') as shopee,
          count(*) filter (where f.platform = 'tiktok') as tiktok,
          count(*) filter (where f.platform = 'manual') as manual
        from feed f
        where wms_private.order_status_group(f.platform, f.source_status, false) <> 'cancelled' and (f.ordered_at at time zone 'Asia/Jakarta')::date = d.today - d.ago
      ) c
    ),
    'stores', case when wms_private.has_management_access() then coalesce((
      select jsonb_agg(jsonb_build_object('platform', g.platform, 'total', g.total, 'lastSyncedAt', g.synced_at)
        order by g.platform)
      from (
        select s.platform, count(*) as total, max(o.synced_at) as synced_at
        from public.marketplace_stores s
        left join lateral (select max(x.synced_at) as synced_at from public.orders x where x.store_id = s.id) o on true
        where s.platform <> 'manual'
        group by s.platform
      ) g
    ), '[]'::jsonb) end
  )
  where wms_private.has_warehouse_access();
$function$;

create table public.manual_orders (
  order_id uuid primary key references public.orders (id) on delete cascade,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  closed_by uuid references public.profiles (id),
  closed_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) between 1 and 500),
  delivery_method text check (delivery_method in ('pickup', 'ship')),
  recipient_name text check (char_length(recipient_name) between 1 and 100),
  recipient_phone text check (recipient_phone ~ '^\+?[0-9]{8,15}$'),
  recipient_address text check (char_length(recipient_address) between 10 and 500),
  payment_method text check (payment_method in ('dfod', 'transfer')),
  delivery_by uuid references public.profiles (id),
  delivery_at timestamptz,
  check ((closed_by is null) = (closed_at is null)),
  check ((delivery_method is null) = (delivery_at is null) and (delivery_by is null) = (delivery_at is null)),
  -- Data penerima wajib lengkap saat dikirim, dan tidak disimpan saat diambil sendiri.
  check (num_nonnulls(recipient_name, recipient_phone, recipient_address, payment_method)
    = case when delivery_method = 'ship' then 4 else 0 end)
);
comment on table public.manual_orders is 'Pembuat, cara penyerahan, data penerima, dan penutup pesanan manual. Hanya dibaca dan ditulis melalui RPC.';
alter table public.manual_orders enable row level security;
revoke all on table public.manual_orders from public, anon, authenticated;

-- Kosong untuk pesanan marketplace. method kosong berarti cara penyerahan belum dipilih.
create function wms_private.manual_delivery(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('method', m.delivery_method, 'recipientName', m.recipient_name,
    'recipientPhone', m.recipient_phone, 'recipientAddress', m.recipient_address, 'paymentMethod', m.payment_method)
  from public.manual_orders m where m.order_id = p_order_id;
$$;
revoke all on function wms_private.manual_delivery(uuid) from public, anon, authenticated;

-- Pesanan manual baru siap dipacking setelah cara penyerahannya dipilih.
CREATE OR REPLACE FUNCTION wms_private.packing_readiness()
 RETURNS TABLE(order_id uuid, ordered_at timestamp with time zone, goods_ready boolean, ready boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with stocked as materialized (
    select a.order_id, bool_and(a.from_rak >= a.quantity) as complete
    from wms_private.pipeline_allocation() a
    group by a.order_id
  ),
  goods as materialized (
    select o.id, o.store_id, o.ordered_at, o.packages,
      s.complete and not exists (
        select 1 from wms_private.seller_lines(o.work_items) l
        left join public.order_seller_receipts r on r.order_id = o.id and r.item_key = l.item_key
        where coalesce(r.quantity, 0) < l.quantity
      ) as complete
    from stocked s join public.orders o on o.id = s.order_id
  ),
  incomplete_packages as (
    select distinct g.store_id, p.package->'id' as package_id
    from goods g cross join lateral jsonb_array_elements(g.packages) as p(package)
    where not g.complete and p.package->'id' is not null
  )
  select g.id, g.ordered_at, g.complete,
    g.complete and not exists (
      select 1 from jsonb_array_elements(g.packages) as p(package)
      join incomplete_packages i on i.store_id = g.store_id and i.package_id = p.package->'id'
    )
    and not exists (select 1 from public.manual_orders m where m.order_id = g.id and m.delivery_method is null)
  from goods g;
$function$;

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
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, store_name text, platform marketplace_platform, items jsonb, short_quantity integer, combined_orders jsonb, seller_items jsonb, ready boolean, ship_by timestamp with time zone, due_status text, priorities jsonb, cancel_requested boolean, delivery jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with queue as materialized (
    select r.order_id, r.ready
    from wms_private.packing_readiness() r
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
    l.items, l.short_quantity, wms_private.combined_orders(o.id),
    wms_private.seller_items(o.id, o.work_items), q.ready, o.ship_by,
    wms_private.due_status(o.ship_by, wms_private.order_status_group(s.platform, o.source_status, false), now()),
    wms_private.order_priority_notes(o.id), o.cancel_requested, wms_private.manual_delivery(o.id)
  from queue q
  join lines l on l.order_id = q.order_id
  join public.orders o on o.id = q.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ordered_at, o.id;
$function$;

drop function public.find_packing_package(text);
CREATE OR REPLACE FUNCTION public.find_packing_package(p_code text)
 RETURNS TABLE(id uuid, external_order_id text, store_id uuid, store_name text, platform marketplace_platform, state text, packed_at timestamp with time zone, packed_by_name text, buyer_message text, package_count integer, items jsonb, short_quantity integer, seller_items jsonb, cancel_requested boolean, delivery jsonb)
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
    wms_private.manual_delivery(o.id)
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

-- Tampilan choice berisi pesanan manual yang barangnya siap dan menunggu pilihan seller.
drop function public.get_seller_orders(text, integer);
CREATE OR REPLACE FUNCTION public.get_seller_orders(p_view text DEFAULT 'waiting'::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, store_name text, platform marketplace_platform, items jsonb, packing_status text, packed_at timestamp with time zone, production_stage text, status_group text, ship_by timestamp with time zone, note text, goods_ready boolean, delivery jsonb, cancel_reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with mine as (
    select o.*, s.display_name as store_name, s.platform, k.packed_at,
      wms_private.order_display_group(o.id, wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null)) as status_group,
      case
        when k.order_id is not null then 'packed'
        when not exists (select 1 from wms_private.warehouse_lines(o.work_items)) then 'not_warehouse'
        when wms_private.is_awaiting_packing(s.platform, o.source_status) then 'waiting'
        else 'other'
      end as packing_status
    from public.orders o
    join public.marketplace_stores s on s.id = o.store_id
    join public.store_sellers ss on ss.store_id = s.id and ss.seller_id = (select auth.uid())
    left join public.order_packings k on k.order_id = o.id
    where wms_private.is_seller()
  ),
  readiness as materialized (
    select r.order_id, r.goods_ready from wms_private.packing_readiness() r
    where exists (select 1 from mine where platform = 'manual' and packing_status = 'waiting')
  ),
  stages as (
    select x.order_id,
      (array_agg(x.stage order by wms_private.stage_rank(x.stage) desc))[1] as stage
    from (
      select a.order_id, wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut) as stage
      from wms_private.pipeline_allocation() a
      where a.order_id in (select id from mine where packing_status = 'waiting')
    ) x
    group by x.order_id
  )
  select m.id, m.external_order_id, m.ordered_at, m.source_status, m.store_name, m.platform,
    m.work_items, m.packing_status, m.packed_at, st.stage, m.status_group,
    m.ship_by, case when m.platform = 'manual' then m.buyer_message end, coalesce(r.goods_ready, false),
    wms_private.manual_delivery(m.id), mo.cancel_reason
  from mine m
  left join stages st on st.order_id = m.id
  left join readiness r on r.order_id = m.id
  left join public.manual_orders mo on mo.order_id = m.id
  where case coalesce(p_view, 'all')
    when 'choice' then m.packing_status = 'waiting' and r.goods_ready and mo.order_id is not null and mo.delivery_method is null
    when 'waiting' then m.packing_status = 'waiting'
    when 'packed' then m.packing_status = 'packed'
    else true end
  order by
    case when p_view = 'packed' then m.packed_at end desc nulls last,
    case when p_view in ('waiting', 'choice') then m.ordered_at end asc,
    m.ordered_at desc, m.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$function$;

CREATE OR REPLACE FUNCTION public.get_seller_summary()
 RETURNS TABLE(waiting_orders integer, packed_orders integer, store_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    count(*) filter (
      where k.order_id is null
        and wms_private.is_awaiting_packing(s.platform, o.source_status)
        and exists (select 1 from wms_private.warehouse_lines(o.work_items))
    )::integer,
    count(*) filter (where k.order_id is not null and wms_private.is_awaiting_packing(s.platform, o.source_status))::integer,
    (select count(*)::integer from public.store_sellers x join public.marketplace_stores t on t.id = x.store_id
      where x.seller_id = (select auth.uid()) and t.platform <> 'manual')
  from public.store_sellers ss
  join public.marketplace_stores s on s.id = ss.store_id
  left join public.orders o on o.store_id = s.id
  left join public.order_packings k on k.order_id = o.id
  where wms_private.is_seller() and ss.seller_id = (select auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.get_order_notifications()
 RETURNS TABLE(id uuid, order_id uuid, kind order_notification_kind, created_at timestamp with time zone, external_order_id text, store_name text, platform marketplace_platform, unread boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select n.id, n.order_id, n.kind, n.created_at, o.external_order_id, s.display_name, s.platform,
    n.created_at > coalesce(
      (select r.read_through from public.notification_reads r where r.user_id = (select auth.uid())),
      (select p.created_at from public.profiles p where p.id = (select auth.uid()))
    )
    -- Riwayat sebelum toko dihubungkan ke seller tidak dihitung sebagai notifikasi baru.
    and n.created_at > coalesce(ss.assigned_at, '-infinity')
  from public.order_notifications n
  join public.orders o on o.id = n.order_id
  join public.marketplace_stores s on s.id = o.store_id
  left join public.store_sellers ss
    on ss.store_id = o.store_id and ss.seller_id = (select auth.uid()) and (select wms_private.is_seller())
  where ((select wms_private.has_warehouse_access()) and n.kind <> 'ready') or ss.store_id is not null
  order by n.created_at desc, n.id desc
  limit 50;
$function$;

CREATE OR REPLACE FUNCTION public.claim_push_notifications()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_notifications jsonb;
begin
  -- Pesanan manual seller diberi tahu sekali, saat barangnya siap dan cara penyerahannya belum dipilih.
  if exists (
    select 1 from public.manual_orders m join public.orders o on o.id = m.order_id
    join public.store_sellers ss on ss.store_id = o.store_id
    where o.source_status = 'READY' and m.delivery_method is null
      and not exists (select 1 from public.order_notifications n where n.order_id = o.id and n.kind = 'ready')
  ) then
    insert into public.order_notifications (order_id, kind)
    select r.order_id, 'ready' from wms_private.packing_readiness() r
    join public.manual_orders m on m.order_id = r.order_id and m.delivery_method is null
    join public.orders o on o.id = r.order_id
    join public.store_sellers ss on ss.store_id = o.store_id
    where r.goods_ready
    on conflict (order_id, kind) do nothing;
  end if;

  with claimed as (
    update public.order_notifications n set push_claimed_at = now()
    where n.push_claimed_at is null
    returning n.id, n.order_id, n.kind, n.created_at
  )
  select jsonb_agg(jsonb_build_object(
    'id', c.id, 'orderId', c.order_id, 'kind', c.kind, 'storeId', o.store_id,
    'externalOrderId', o.external_order_id, 'storeName', s.display_name
  ) order by c.created_at)
  into v_notifications
  from claimed c
  join public.orders o on o.id = c.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where c.created_at > now() - interval '1 hour';
  if v_notifications is null then return null; end if;

  return jsonb_build_object(
    'notifications', v_notifications,
    'subscriptions', coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
      from public.push_subscriptions p
      join public.profiles u on u.id = p.user_id and u.role in ('warehouse_admin', 'owner', 'super_admin')
    ), '[]'::jsonb),
    'sellerSubscriptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'storeIds', st.ids
      ))
      from public.push_subscriptions p
      join public.profiles u on u.id = p.user_id and u.role = 'seller'
      join (
        select seller_id, jsonb_agg(store_id) as ids from public.store_sellers group by seller_id
      ) st on st.seller_id = u.id
    ), '[]'::jsonb)
  );
end;
$function$;

-- Produk yang bisa dimasukkan ke pesanan manual: barang satuan dan paket yang diproses gudang.
create function public.find_manual_order_products(p_search text)
returns table (sku text, display_name text) language sql stable security definer set search_path = '' as $$
  select m.sku, m.display_name from public.master_products m
  where (wms_private.is_seller() or wms_private.has_warehouse_access()) and nullif(btrim(p_search), '') is not null
    and m.process_in_warehouse and m.seller_store_id is null
    and (strpos(lower(m.sku), lower(btrim(p_search))) > 0 or strpos(lower(m.display_name), lower(btrim(p_search))) > 0)
  order by m.sku limit 20;
$$;

-- p_request_id menjadi ID pesanan, jadi kiriman ulang dari jaringan yang putus tidak membuat pesanan ganda.
create function public.create_manual_order(p_request_id uuid, p_items jsonb, p_ship_date date default null, p_note text default null)
returns table (id uuid, external_order_id text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_seller boolean := wms_private.is_seller();
  v_store uuid;
  v_number text;
  v_sequence integer;
  v_items jsonb;
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_note text := nullif(btrim(p_note), '');
begin
  if not v_seller and not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Seller or warehouse access is required';
  end if;
  if p_request_id is null then
    raise check_violation using message = 'Request is required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('manual_order', 0));
  if exists (select 1 from public.orders o where o.id = p_request_id) then
    return query select o.id, o.external_order_id from public.orders o
      join public.manual_orders m on m.order_id = o.id
      where o.id = p_request_id and m.created_by = v_user;
    if not found then raise unique_violation using message = 'Request was already used'; end if;
    return;
  end if;

  if char_length(v_note) > 500 then
    raise check_violation using message = 'Note is too long';
  end if;
  if p_ship_date < v_today or p_ship_date > v_today + 365 then
    raise check_violation using message = 'Ship date is out of range';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise check_violation using message = 'Order items are not valid';
  end if;
  if jsonb_array_length(p_items) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(p_items) as e(entry)
    where jsonb_typeof(entry) <> 'object' or nullif(entry->>'sku', '') is null
      or coalesce(entry->>'quantity', '') !~ '^[1-9][0-9]{0,3}$'
  ) or (select count(*) <> count(distinct entry->>'sku') from jsonb_array_elements(p_items) as e(entry)) then
    raise check_violation using message = 'Order items are not valid';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e(entry)
    left join public.master_products m on m.sku = entry->>'sku' and m.process_in_warehouse and m.seller_store_id is null
    where m.sku is null
  ) then
    raise no_data_found using message = 'Order product was not found';
  end if;
  select jsonb_agg(jsonb_build_object(
      'sku', m.sku, 'product', m.display_name, 'quantity', (entry->>'quantity')::integer, 'imageUrl', m.image_url
    ) order by n)
    into v_items
    from jsonb_array_elements(p_items) with ordinality as e(entry, n)
    join public.master_products m on m.sku = entry->>'sku';

  -- Setiap seller punya sumber sendiri, jadi pesanan, notifikasi, dan returnya terpisah dari seller lain.
  insert into public.marketplace_stores (platform, external_shop_id, display_name)
    select 'manual', case when v_seller then v_user::text else 'manual' end,
      case when v_seller then coalesce(nullif(btrim(p.display_name), ''), 'Seller') else 'Pesanan manual' end
    from public.profiles p where p.id = v_user
  on conflict (platform, external_shop_id) do update set display_name = excluded.display_name
  returning marketplace_stores.id into v_store;
  if v_seller then
    insert into public.store_sellers (store_id, seller_id) values (v_store, v_user) on conflict (store_id) do nothing;
  end if;

  v_number := 'MNL-' || to_char(v_today, 'YYMMDD') || '-';
  select coalesce(max(substr(o.external_order_id, 12)::integer), 0) + 1 into v_sequence
    from public.orders o join public.manual_orders m on m.order_id = o.id
    where starts_with(o.external_order_id, v_number);
  v_number := v_number || lpad(v_sequence::text, greatest(3, length(v_sequence::text)), '0');

  insert into public.orders (id, store_id, external_order_id, source_status, ordered_at, source_updated_at, items, ship_by, buyer_message)
    values (p_request_id, v_store, v_number, 'READY', now(), now(), v_items,
      ((p_ship_date + 1)::timestamp at time zone 'Asia/Jakarta') - interval '1 second', v_note);
  insert into public.manual_orders (order_id, created_by) values (p_request_id, v_user);
  return query select p_request_id, v_number;
end;
$$;

-- Dipilih seller, atau gudang atas nama seller, setelah barangnya siap. Masih bisa diganti sampai dipacking.
create function public.set_manual_delivery(
  p_order_id uuid, p_method text, p_recipient_name text default null, p_recipient_phone text default null,
  p_recipient_address text default null, p_payment_method text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_current text;
  v_ship boolean := p_method = 'ship';
  v_name text := btrim(p_recipient_name);
  v_phone text := regexp_replace(p_recipient_phone, '[[:space:]().-]', '', 'g');
  v_address text := btrim(p_recipient_address);
begin
  if not wms_private.is_seller() and not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Seller or warehouse access is required';
  end if;
  select o.source_status, m.delivery_method into v_status, v_current from public.orders o
    join public.manual_orders m on m.order_id = o.id
    where o.id = p_order_id and (wms_private.has_warehouse_access() or wms_private.owns_store(o.store_id))
    for update of o;
  if not found then
    raise no_data_found using message = 'Manual order was not found';
  end if;
  if v_status <> 'READY' then
    raise check_violation using message = 'Manual order is already closed';
  end if;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise check_violation using message = 'Order is already packed';
  end if;
  if p_method is null or p_method not in ('pickup', 'ship') then
    raise check_violation using message = 'Delivery method is not valid';
  end if;
  if v_ship and not (
    coalesce(char_length(v_name), 0) between 1 and 100 and coalesce(v_phone, '') ~ '^\+?[0-9]{8,15}$'
    and coalesce(char_length(v_address), 0) between 10 and 500 and coalesce(p_payment_method, '') in ('dfod', 'transfer')
  ) then
    raise check_violation using message = 'Recipient is not complete';
  end if;
  if v_current is null and not exists (
    select 1 from wms_private.packing_readiness() r where r.order_id = p_order_id and r.goods_ready
  ) then
    raise check_violation using message = 'Goods are not ready';
  end if;
  update public.manual_orders set delivery_method = p_method,
    recipient_name = case when v_ship then v_name end, recipient_phone = case when v_ship then v_phone end,
    recipient_address = case when v_ship then v_address end, payment_method = case when v_ship then p_payment_method end,
    delivery_by = (select auth.uid()), delivery_at = now()
    where order_id = p_order_id;
  -- Menyiarkan perubahan ke layar gudang yang sedang terbuka.
  update public.orders set synced_at = now() where id = p_order_id;
end;
$$;

-- Menutup pesanan manual: batal sebelum dipacking, atau selesai setelah barangnya diserahkan.
create function wms_private.close_manual_order(p_order_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_packed boolean;
begin
  if not wms_private.has_warehouse_access() and not (wms_private.is_seller() and p_status = 'CANCELLED') then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  select o.source_status into v_status from public.orders o
    join public.manual_orders m on m.order_id = o.id
    where o.id = p_order_id and (wms_private.has_warehouse_access() or wms_private.owns_store(o.store_id))
    for update of o;
  if not found then
    raise no_data_found using message = 'Manual order was not found';
  end if;
  if v_status <> 'READY' then
    raise check_violation using message = 'Manual order is already closed';
  end if;
  v_packed := exists (select 1 from public.order_packings where order_id = p_order_id);
  if p_status = 'CANCELLED' and v_packed then
    raise check_violation using message = 'Order is already packed';
  end if;
  if p_status = 'COMPLETED' and not v_packed then
    raise check_violation using message = 'Order is not packed yet';
  end if;
  update public.orders set source_status = p_status, source_updated_at = now(), synced_at = now() where id = p_order_id;
  update public.manual_orders set closed_by = (select auth.uid()), closed_at = now(), cancel_reason = p_reason
    where order_id = p_order_id;
end;
$$;
revoke all on function wms_private.close_manual_order(uuid, text, text) from public, anon, authenticated;

create function public.cancel_manual_order(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(char_length(btrim(p_reason)), 0) not between 1 and 500 then
    raise check_violation using message = 'Reason is required';
  end if;
  perform wms_private.close_manual_order(p_order_id, 'CANCELLED', btrim(p_reason));
end;
$$;

create function public.complete_manual_order(p_order_id uuid)
returns void language sql security definer set search_path = '' as $$
  select wms_private.close_manual_order(p_order_id, 'COMPLETED', null);
$$;

create function public.get_manual_order(p_order_id uuid)
returns table (
  created_by_name text, created_at timestamptz, closed_by_name text, closed_at timestamptz, cancel_reason text,
  delivery jsonb, delivery_by_name text, delivery_at timestamptz, goods_ready boolean
)
language sql stable security definer set search_path = '' as $$
  select c.display_name, m.created_at, x.display_name, m.closed_at, m.cancel_reason,
    wms_private.manual_delivery(m.order_id), d.display_name, m.delivery_at,
    m.closed_at is null and coalesce((
      select r.goods_ready from wms_private.packing_readiness() r where r.order_id = m.order_id
    ), false)
  from public.manual_orders m
  left join public.profiles c on c.id = m.created_by
  left join public.profiles x on x.id = m.closed_by
  left join public.profiles d on d.id = m.delivery_by
  where m.order_id = p_order_id and wms_private.has_warehouse_access();
$$;

revoke all on function
  public.find_manual_order_products(text), public.create_manual_order(uuid, jsonb, date, text),
  public.set_manual_delivery(uuid, text, text, text, text, text),
  public.cancel_manual_order(uuid, text), public.complete_manual_order(uuid), public.get_manual_order(uuid),
  public.get_packing_queue(integer, text), public.find_packing_package(text), public.get_seller_orders(text, integer)
  from public, anon, authenticated;
grant execute on function
  public.find_manual_order_products(text), public.create_manual_order(uuid, jsonb, date, text),
  public.set_manual_delivery(uuid, text, text, text, text, text),
  public.cancel_manual_order(uuid, text), public.complete_manual_order(uuid), public.get_manual_order(uuid),
  public.get_packing_queue(integer, text), public.find_packing_package(text), public.get_seller_orders(text, integer)
  to authenticated;

commit;
