-- Daftar Pesanan: tab Perlu Dikirim, filter toko, platform, pencarian, dan urutan (ADR-014).
begin;

drop function public.get_order_list(text, boolean, timestamptz, uuid);
drop function public.get_order_group_counts(boolean);

create function wms_private.order_feed_filtered(
  p_platform text, p_store_id uuid, p_search text, p_warehouse_only boolean
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_id uuid, store_name text, platform public.marketplace_platform,
  status_group text, packed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status,
    case when p_warehouse_only then eligible.items else o.items end,
    s.id, s.display_name, s.platform,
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
    and (not p_warehouse_only or eligible.items is not null)
    and (coalesce(p_platform, 'all') = 'all' or s.platform::text = p_platform)
    and (p_store_id is null or s.id = p_store_id)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(o.external_order_id), lower(btrim(p_search))) > 0
      or strpos(lower(o.items::text), lower(btrim(p_search))) > 0
    );
$$;

revoke all on function wms_private.order_feed_filtered(text, uuid, text, boolean) from public, anon, authenticated;

-- p_tab: all, unpaid, to_ship (ready + packed), shipped, completed, cancelled, failed, returned, other.
-- p_processed berlaku di to_ship: pending (belum dipacking) atau done (sudah dipacking).
create function public.get_order_list(
  p_tab text default 'all',
  p_processed text default 'all',
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false,
  p_sort text default 'newest',
  p_offset integer default 0
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_id uuid, store_name text, platform public.marketplace_platform,
  status_group text, packed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select f.*
  from wms_private.order_feed_filtered(p_platform, p_store_id, p_search, coalesce(p_warehouse_only, false)) f
  where case coalesce(p_tab, 'all')
      when 'all' then true
      when 'to_ship' then case coalesce(p_processed, 'all')
        when 'pending' then f.status_group = 'ready'
        when 'done' then f.status_group = 'packed'
        else f.status_group in ('ready', 'packed')
      end
      else f.status_group = p_tab
    end
  order by
    case when p_sort = 'oldest' then f.ordered_at end asc,
    case when p_sort = 'oldest' then f.id end asc,
    f.ordered_at desc, f.id desc
  limit 21 offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_order_group_counts(
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false
)
returns table (status_group text, total integer)
language sql stable security definer set search_path = '' as $$
  select f.status_group, count(*)::integer
  from wms_private.order_feed_filtered(p_platform, p_store_id, p_search, coalesce(p_warehouse_only, false)) f
  group by f.status_group;
$$;

revoke all on function
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer),
  public.get_order_group_counts(text, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer),
  public.get_order_group_counts(text, uuid, text, boolean)
  to authenticated;

-- Digantikan order_feed_filtered.
drop function wms_private.order_feed(boolean);

commit;
