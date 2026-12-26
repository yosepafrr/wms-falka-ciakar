-- WMS-040: waktu pesanan dibatalkan otomatis oleh marketplace.
-- Diisi dari cancel_order_sla_time TikTok Shop. Shopee tidak mengirimnya, jadi tetap kosong dan tidak diperkirakan.
begin;

alter table public.orders add column cancel_by timestamptz;

create or replace function public.complete_marketplace_event(
  p_event_id uuid, p_claim_id uuid, p_source_status text, p_ordered_at timestamptz,
  p_source_updated_at timestamptz, p_items jsonb, p_details jsonb default null
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  event wms_private.marketplace_events%rowtype;
begin
  select * into event from wms_private.marketplace_events
    where id = p_event_id and claim_id = p_claim_id and status = 'processing' and lease_until > now()
    for update;
  if not found then return false; end if;

  insert into public.orders as o (
    store_id, external_order_id, source_status, ordered_at, source_updated_at, items,
    ship_by, buyer_message, shipping_service, shipping_carrier, packages, cancel_by
  )
    values (
      event.store_id, event.external_order_id, p_source_status, p_ordered_at, p_source_updated_at, p_items,
      (p_details->>'shipBy')::timestamptz, nullif(btrim(p_details->>'buyerMessage'), ''),
      p_details->>'shippingService', p_details->>'shippingCarrier', coalesce(p_details->'packages', '[]'::jsonb),
      (p_details->>'cancelBy')::timestamptz
    )
    on conflict (store_id, external_order_id) do update
      set source_status = excluded.source_status, ordered_at = excluded.ordered_at,
          source_updated_at = excluded.source_updated_at, items = excluded.items, synced_at = now(),
          ship_by = case when p_details is null then o.ship_by else excluded.ship_by end,
          buyer_message = case when p_details is null then o.buyer_message else excluded.buyer_message end,
          shipping_service = case when p_details is null then o.shipping_service else excluded.shipping_service end,
          shipping_carrier = case when p_details is null then o.shipping_carrier else excluded.shipping_carrier end,
          packages = case when p_details is null then o.packages else excluded.packages end,
          -- Worker versi lama tidak mengirim cancelBy, jadi nilai yang ada dipertahankan.
          cancel_by = case when p_details ? 'cancelBy' then excluded.cancel_by else o.cancel_by end
      where o.source_updated_at <= excluded.source_updated_at;

  update wms_private.marketplace_events set status = 'completed', claim_id = null, lease_until = null, last_error = null
    where id = event.id;
  return true;
end;
$$;

drop function public.get_hanca_deadlines();
create function public.get_hanca_deadlines()
returns table (
  order_id uuid, external_order_id text, store_name text, sku text, product text, variant text,
  stage text, quantity integer, ship_by timestamptz, sewers text, cancel_by timestamptz
)
language sql stable security definer set search_path = '' as $$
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
    ) end, o.cancel_by
  from goods g
  join public.orders o on o.id = g.order_id
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (values ('cut', g.to_cut), ('sew', g.cut), ('sewing', g.sewing)) as v(stage, quantity)
  where v.quantity > 0 and o.ship_by < now() + interval '48 hours'
  order by o.ship_by, o.ordered_at, o.id, g.sku, v.stage
  limit 100;
$$;

drop function public.get_finishing_deadlines();
create function public.get_finishing_deadlines()
returns table (
  order_id uuid, external_order_id text, store_name text, sku text, product text, variant text,
  stage text, quantity integer, ship_by timestamptz, sewers text, cancel_by timestamptz
)
language sql stable security definer set search_path = '' as $$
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
      where l.sku = g.sku and l.stage = 'finishing' and l.quantity > 0), o.cancel_by
  from goods g
  join public.orders o on o.id = g.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where g.quantity > 0 and o.ship_by < now() + interval '48 hours'
  order by o.ship_by, o.ordered_at, o.id, g.sku
  limit 100;
$$;

-- cancel_by hanya untuk pesanan yang masih perlu dikirim.
drop function public.get_order_detail(uuid);
CREATE FUNCTION public.get_order_detail(p_order_id uuid)
 RETURNS TABLE(id uuid, external_order_id text, ordered_at timestamp with time zone, source_status text, items jsonb, store_name text, platform marketplace_platform, status_group text, packed_at timestamp with time zone, ship_by timestamp with time zone, due_status text, buyer_message text, shipping_service text, shipping_carrier text, packages jsonb, can_print boolean, can_correct boolean, lines jsonb, corrections jsonb, synced_at timestamp with time zone, seller_items jsonb, cancel_by timestamp with time zone)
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
    case when g.status_group in ('ready', 'arranged', 'packed') then o.cancel_by end
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group
  ) g
  where o.id = p_order_id and wms_private.has_warehouse_access();
$function$;

revoke all on function public.get_hanca_deadlines(), public.get_finishing_deadlines(), public.get_order_detail(uuid)
  from public, anon, authenticated;
grant execute on function public.get_hanca_deadlines(), public.get_finishing_deadlines(), public.get_order_detail(uuid)
  to authenticated;

commit;
