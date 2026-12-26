-- Kelompok status Daftar Pesanan dari status asli Shopee dan TikTok Shop (ADR-014).
begin;

-- unpaid, ready, packed, shipped, completed, cancelled, failed, returned, other.
create function wms_private.order_status_group(
  p_platform public.marketplace_platform,
  p_status text,
  p_packed boolean
)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_platform = 'shopee' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'READY_TO_SHIP' then case when p_packed then 'packed' else 'ready' end
      when 'PROCESSED' then case when p_packed then 'packed' else 'ready' end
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
      when 'PARTIALLY_SHIPPING' then case when p_packed then 'packed' else 'ready' end
      when 'AWAITING_COLLECTION' then case when p_packed then 'packed' else 'ready' end
      when 'IN_TRANSIT' then 'shipped'
      when 'DELIVERED' then 'completed'
      when 'COMPLETED' then 'completed'
      when 'CANCELLED' then 'cancelled'
      else 'other'
    end
    else 'other'
  end;
$$;

revoke all on function wms_private.order_status_group(public.marketplace_platform, text, boolean)
  from public, anon, authenticated;

create function wms_private.order_feed(p_warehouse_only boolean)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_name text, platform public.marketplace_platform, status_group text, packed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    case when p_warehouse_only then eligible.items else o.items end,
    s.display_name, s.platform,
    wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null),
    k.packed_at
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  left join public.order_packings k on k.order_id = o.id
  cross join lateral (
    select jsonb_agg(item order by line_number) as items
    from jsonb_array_elements(o.items) with ordinality as lines(item, line_number)
    join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  ) eligible
  where wms_private.has_warehouse_access()
    and (not p_warehouse_only or eligible.items is not null);
$$;

revoke all on function wms_private.order_feed(boolean) from public, anon, authenticated;

create function public.get_order_list(
  p_group text default 'all',
  p_warehouse_only boolean default false,
  p_before_ordered_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_name text, platform public.marketplace_platform, status_group text, packed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select f.*
  from wms_private.order_feed(coalesce(p_warehouse_only, false)) f
  where (coalesce(p_group, 'all') = 'all' or f.status_group = p_group)
    and (p_before_ordered_at is null or (f.ordered_at, f.id) < (p_before_ordered_at, p_before_id))
  order by f.ordered_at desc, f.id desc
  limit 21;
$$;

create function public.get_order_group_counts(p_warehouse_only boolean default false)
returns table (status_group text, total integer)
language sql stable security definer set search_path = '' as $$
  select f.status_group, count(*)::integer
  from wms_private.order_feed(coalesce(p_warehouse_only, false)) f
  group by f.status_group;
$$;

revoke all on function
  public.get_order_list(text, boolean, timestamptz, uuid),
  public.get_order_group_counts(boolean)
  from public, anon, authenticated;
grant execute on function
  public.get_order_list(text, boolean, timestamptz, uuid),
  public.get_order_group_counts(boolean)
  to authenticated;

commit;
