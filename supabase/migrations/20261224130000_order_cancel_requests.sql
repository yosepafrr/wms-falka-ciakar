-- WMS-043: penanda pembeli meminta pembatalan, dari is_buyer_request_cancel TikTok Shop.
-- Penanda hanya memperingatkan. Packing, stok, dan produksi tetap memakai status pesanan.
begin;

alter table public.orders add column cancel_requested boolean not null default false;

-- Hanya untuk pesanan yang masih perlu dikirim. Permintaan yang sudah diputuskan mengikuti status pesanan.
create function wms_private.cancel_requested(p_order_id uuid, p_group text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_group in ('ready', 'arranged', 'packed')
    and exists (select 1 from public.orders o where o.id = p_order_id and o.cancel_requested);
$$;
revoke all on function wms_private.cancel_requested(uuid, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.complete_marketplace_event(p_event_id uuid, p_claim_id uuid, p_source_status text, p_ordered_at timestamp with time zone, p_source_updated_at timestamp with time zone, p_items jsonb, p_details jsonb DEFAULT NULL::jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  event wms_private.marketplace_events%rowtype;
begin
  select * into event from wms_private.marketplace_events
    where id = p_event_id and claim_id = p_claim_id and status = 'processing' and lease_until > now()
    for update;
  if not found then return false; end if;

  insert into public.orders as o (
    store_id, external_order_id, source_status, ordered_at, source_updated_at, items,
    ship_by, buyer_message, shipping_service, shipping_carrier, packages, cancel_by, cancel_requested
  )
    values (
      event.store_id, event.external_order_id, p_source_status, p_ordered_at, p_source_updated_at, p_items,
      (p_details->>'shipBy')::timestamptz, nullif(btrim(p_details->>'buyerMessage'), ''),
      p_details->>'shippingService', p_details->>'shippingCarrier', coalesce(p_details->'packages', '[]'::jsonb),
      (p_details->>'cancelBy')::timestamptz, coalesce((p_details->>'cancelRequested')::boolean, false)
    )
    on conflict (store_id, external_order_id) do update
      set source_status = excluded.source_status, ordered_at = excluded.ordered_at,
          source_updated_at = excluded.source_updated_at, items = excluded.items, synced_at = now(),
          ship_by = case when p_details is null then o.ship_by else excluded.ship_by end,
          buyer_message = case when p_details is null then o.buyer_message else excluded.buyer_message end,
          shipping_service = case when p_details is null then o.shipping_service else excluded.shipping_service end,
          shipping_carrier = case when p_details is null then o.shipping_carrier else excluded.shipping_carrier end,
          packages = case when p_details is null then o.packages else excluded.packages end,
          -- Worker versi lama tidak mengirim cancelBy dan cancelRequested, jadi nilai yang ada dipertahankan.
          cancel_by = case when p_details ? 'cancelBy' then excluded.cancel_by else o.cancel_by end,
          cancel_requested = case when p_details ? 'cancelRequested' then excluded.cancel_requested else o.cancel_requested end
      where o.source_updated_at <= excluded.source_updated_at;

  update wms_private.marketplace_events set status = 'completed', claim_id = null, lease_until = null, last_error = null
    where id = event.id;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION wms_private.matches_attention(p_attention text, p_order_id uuid, p_group text, p_platform marketplace_platform, p_status text, p_ship_by timestamp with time zone, p_buyer_message text, p_packages jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case coalesce(p_attention, 'all')
    when 'all' then true
    when 'overdue' then coalesce(wms_private.due_status(p_ship_by, p_group, now()) = 'overdue', false)
    when 'today' then coalesce(wms_private.due_status(p_ship_by, p_group, now()) = 'today', false)
    when 'cancel_request' then wms_private.cancel_requested(p_order_id, p_group)
    when 'message' then p_group in ('ready', 'arranged') and p_buyer_message is not null
    when 'unprinted' then case
      when p_group in ('arranged', 'packed')
        and wms_private.order_status_group(p_platform, p_status, false) = 'arranged'
      then exists (
        select 1 from jsonb_array_elements(wms_private.packages_with_prints(p_order_id, p_packages)) p
        where (p->>'printCount')::integer = 0
      )
      else false
    end
    else false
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
        'date', d.today - d.ago, 'shopee', c.shopee, 'tiktok', c.tiktok
      ) order by d.ago desc)
      from days d
      cross join lateral (
        select count(*) filter (where f.platform = 'shopee') as shopee,
          count(*) filter (where f.platform = 'tiktok') as tiktok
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
        group by s.platform
      ) g
    ), '[]'::jsonb) end
  )
  where wms_private.has_warehouse_access();
$function$;

drop function public.get_order_list(text, text, text, uuid, text, boolean, text, integer, text);
CREATE FUNCTION public.get_order_list(p_tab text DEFAULT 'all'::text, p_processed text DEFAULT 'all'::text, p_platform text DEFAULT 'all'::text, p_store_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_warehouse_only boolean DEFAULT false, p_sort text DEFAULT 'newest'::text, p_offset integer DEFAULT 0, p_attention text DEFAULT 'all'::text)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_id uuid, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, due_status text, has_buyer_message boolean, shipping_service text, shipping_carrier text, packages jsonb, cancel_requested boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      and wms_private.matches_attention(
        p_attention, f.id, f.status_group, f.platform, f.source_status, f.ship_by, f.buyer_message, f.packages
      )
    order by position
    limit 21 offset greatest(coalesce(p_offset, 0), 0)
  )
  select p.id, p.external_order_id, p.ordered_at, p.source_status,
    wms_private.items_with_components(p.items),
    p.store_id, p.store_name, p.platform, p.status_group, p.packed_at, p.ship_by,
    wms_private.due_status(p.ship_by, p.status_group, now()),
    p.buyer_message is not null, p.shipping_service, p.shipping_carrier,
    wms_private.packages_with_prints(p.id, p.packages),
    wms_private.cancel_requested(p.id, p.status_group)
  from page p
  order by p.position;
$function$;

drop function public.get_packing_queue(integer, text);
CREATE FUNCTION public.get_packing_queue(p_offset integer DEFAULT 0, p_view text DEFAULT 'all'::text)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, store_name text, platform marketplace_platform, items jsonb, short_quantity integer, combined_orders jsonb, seller_items jsonb, ready boolean, ship_by timestamp with time zone, due_status text, priorities jsonb, cancel_requested boolean)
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
    wms_private.order_priority_notes(o.id), o.cancel_requested
  from queue q
  join lines l on l.order_id = q.order_id
  join public.orders o on o.id = q.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ordered_at, o.id;
$function$;

drop function public.find_packing_package(text);
CREATE FUNCTION public.find_packing_package(p_code text)
 RETURNS TABLE(id uuid, external_order_id text, store_id uuid, store_name text, platform marketplace_platform, state text, packed_at timestamp with time zone, packed_by_name text, buyer_message text, package_count integer, items jsonb, short_quantity integer, seller_items jsonb, cancel_requested boolean)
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
    wms_private.cancel_requested(o.id, wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null))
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

drop function public.get_order_detail(uuid);
CREATE FUNCTION public.get_order_detail(p_order_id uuid)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, due_status text, buyer_message text, shipping_service text, shipping_carrier text, packages jsonb, can_print boolean, can_correct boolean, lines jsonb, corrections jsonb, synced_at timestamp with time zone, seller_items jsonb, cancel_by timestamp with time zone, cancel_requested boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    wms_private.items_with_components(o.work_items),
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
      where c.order_id = o.id
    ), '[]'::jsonb),
    o.synced_at,
    case when exists (select 1 from wms_private.warehouse_lines(o.work_items))
      then wms_private.seller_items(o.id, o.work_items) else '[]'::jsonb end,
    case when g.status_group in ('ready', 'arranged', 'packed') then o.cancel_by end,
    wms_private.cancel_requested(o.id, g.status_group)
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group
  ) g
  where o.id = p_order_id and wms_private.has_warehouse_access();
$function$;

drop function public.get_hanca_deadlines();
CREATE FUNCTION public.get_hanca_deadlines()
 RETURNS TABLE(order_id uuid, external_order_id text, store_name text, sku text, product text, variant text, stage text, quantity integer, ship_by timestamp with time zone, sewers text, cancel_by timestamp with time zone, cancel_requested boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with goods as (
    select s.order_id, s.sku, min(s.product) as product, min(s.variant) as variant,
      sum(s.to_cut)::integer as to_cut, sum(s.from_cut)::integer as cut, sum(s.from_sewing)::integer as sewing
    from wms_private.stock_segments() s
    where wms_private.can_manage_sewing()
    group by s.order_id, s.sku
  )
  select o.id, o.external_order_id, s.display_name, g.sku, g.product, g.variant, v.stage, v.quantity, o.ship_by,
    case when v.stage = 'sewing' then (
      select string_agg(t.name || ' ' || l.quantity || ' pcs', ', ' order by lower(t.name))
      from public.sewer_levels l join public.team_members t on t.id = l.sewer_id
      where l.sku = g.sku and l.stage = 'sewing' and l.quantity > 0
    ) end, o.cancel_by, o.cancel_requested
  from goods g
  join public.orders o on o.id = g.order_id
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (values ('cut', g.to_cut), ('sew', g.cut), ('sewing', g.sewing)) as v(stage, quantity)
  where v.quantity > 0 and o.ship_by < now() + interval '48 hours'
  order by o.ship_by, o.ordered_at, o.id, g.sku, v.stage
  limit 100;
$function$;

drop function public.get_finishing_deadlines();
CREATE FUNCTION public.get_finishing_deadlines()
 RETURNS TABLE(order_id uuid, external_order_id text, store_name text, sku text, product text, variant text, stage text, quantity integer, ship_by timestamp with time zone, sewers text, cancel_by timestamp with time zone, cancel_requested boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with goods as (
    select s.order_id, s.sku, min(s.product) as product, min(s.variant) as variant,
      sum(s.from_finishing)::integer as quantity
    from wms_private.stock_segments() s
    where wms_private.can_manage_finishing()
    group by s.order_id, s.sku
  )
  select o.id, o.external_order_id, s.display_name, g.sku, g.product, g.variant, 'finishing', g.quantity, o.ship_by,
    (select string_agg(t.name || ' ' || l.quantity || ' pcs', ', ' order by lower(t.name))
      from public.sewer_levels l join public.team_members t on t.id = l.sewer_id
      where l.sku = g.sku and l.stage = 'finishing' and l.quantity > 0), o.cancel_by, o.cancel_requested
  from goods g
  join public.orders o on o.id = g.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where g.quantity > 0 and o.ship_by < now() + interval '48 hours'
  order by o.ship_by, o.ordered_at, o.id, g.sku
  limit 100;
$function$;

revoke all on function
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer, text),
  public.get_packing_queue(integer, text),
  public.find_packing_package(text),
  public.get_order_detail(uuid),
  public.get_hanca_deadlines(),
  public.get_finishing_deadlines()
  from public, anon, authenticated;
grant execute on function
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer, text),
  public.get_packing_queue(integer, text),
  public.find_packing_package(text),
  public.get_order_detail(uuid),
  public.get_hanca_deadlines(),
  public.get_finishing_deadlines()
  to authenticated;

commit;
