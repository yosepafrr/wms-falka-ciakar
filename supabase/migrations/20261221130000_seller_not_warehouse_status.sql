-- Pesanan tanpa SKU gudang tidak menunggu packing gudang. Seller melihatnya dengan status terpisah.
begin;

create or replace function public.get_seller_orders(p_view text default 'waiting', p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb,
  packing_status text, packed_at timestamptz, production_stage text
)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select o.*, s.display_name as store_name, s.platform, k.packed_at,
      case
        when k.order_id is not null then 'packed'
        when not exists (select 1 from wms_private.warehouse_lines(o.items)) then 'not_warehouse'
        when wms_private.is_awaiting_packing(s.platform, o.source_status) then 'waiting'
        else 'other'
      end as packing_status
    from public.orders o
    join public.marketplace_stores s on s.id = o.store_id
    join public.store_sellers ss on ss.store_id = s.id and ss.seller_id = (select auth.uid())
    left join public.order_packings k on k.order_id = o.id
    where wms_private.is_seller()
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
    m.items, m.packing_status, m.packed_at, st.stage
  from mine m
  left join stages st on st.order_id = m.id
  where coalesce(p_view, 'all') not in ('waiting', 'packed') or m.packing_status = p_view
  order by
    case when p_view = 'packed' then m.packed_at end desc nulls last,
    case when p_view = 'waiting' then m.ordered_at end asc,
    m.ordered_at desc, m.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.get_seller_summary()
returns table (waiting_orders integer, packed_orders integer, store_count integer)
language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (
      where k.order_id is null
        and wms_private.is_awaiting_packing(s.platform, o.source_status)
        and exists (select 1 from wms_private.warehouse_lines(o.items))
    )::integer,
    count(*) filter (where k.order_id is not null and wms_private.is_awaiting_packing(s.platform, o.source_status))::integer,
    (select count(*)::integer from public.store_sellers where seller_id = (select auth.uid()))
  from public.store_sellers ss
  join public.marketplace_stores s on s.id = ss.store_id
  left join public.orders o on o.store_id = s.id
  left join public.order_packings k on k.order_id = o.id
  where wms_private.is_seller() and ss.seller_id = (select auth.uid());
$$;

commit;
