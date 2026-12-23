-- Dasbor gudang: ringkasan pekerjaan dan saringan "perlu perhatian" di Daftar Pesanan memakai aturan yang sama.
begin;

-- p_attention: all, overdue (lewat batas kirim), today (batas kirim hari ini WIB), unprinted (ada label belum dicetak),
-- atau message (pesan pembeli pada pesanan yang belum dipacking). Hanya untuk pesanan yang perlu dikirim.
create function wms_private.matches_attention(
  p_attention text, p_order_id uuid, p_group text, p_platform public.marketplace_platform, p_status text,
  p_ship_by timestamptz, p_buyer_message text, p_packages jsonb
)
returns boolean language sql stable security definer set search_path = '' as $$
  select case coalesce(p_attention, 'all')
    when 'all' then true
    when 'overdue' then coalesce(wms_private.due_status(p_ship_by, p_group, now()) = 'overdue', false)
    when 'today' then coalesce(wms_private.due_status(p_ship_by, p_group, now()) = 'today', false)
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
$$;

drop function public.get_order_list(text, text, text, uuid, text, boolean, text, integer);
drop function public.get_order_group_counts(text, uuid, text, boolean);

-- p_sort: newest, oldest, atau deadline (tenggat kirim terdekat, tanpa tenggat di akhir).
create function public.get_order_list(
  p_tab text default 'all',
  p_processed text default 'all',
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false,
  p_sort text default 'newest',
  p_offset integer default 0,
  p_attention text default 'all'
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_id uuid, store_name text, platform public.marketplace_platform,
  status_group text, packed_at timestamptz, ship_by timestamptz, due_status text,
  has_buyer_message boolean, shipping_service text, shipping_carrier text, packages jsonb
)
language sql stable security definer set search_path = '' as $$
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
    wms_private.packages_with_prints(p.id, p.packages)
  from page p
  order by p.position;
$$;

create function public.get_order_group_counts(
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false,
  p_attention text default 'all'
)
returns table (status_group text, total integer)
language sql stable security definer set search_path = '' as $$
  select f.status_group, count(*)::integer
  from wms_private.order_feed_filtered(p_platform, p_store_id, p_search, coalesce(p_warehouse_only, false)) f
  where wms_private.matches_attention(
    p_attention, f.id, f.status_group, f.platform, f.source_status, f.ship_by, f.buyer_message, f.packages
  )
  group by f.status_group;
$$;

-- Tanpa akses gudang hasilnya null. stores hanya diisi untuk Owner dan Super Admin.
-- shortages = SKU yang stok raknya belum menutup pesanan. daily = pesanan masuk per tanggal WIB, tanpa yang batal.
create function public.get_dashboard_summary()
returns jsonb language sql stable security definer set search_path = '' as $$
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
      )) from unnest(array['overdue', 'today', 'unprinted', 'message']) as a(kind)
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
        where f.status_group <> 'cancelled' and (f.ordered_at at time zone 'Asia/Jakarta')::date = d.today - d.ago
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
$$;

revoke all on function
  wms_private.matches_attention(text, uuid, text, public.marketplace_platform, text, timestamptz, text, jsonb),
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer, text),
  public.get_order_group_counts(text, uuid, text, boolean, text),
  public.get_dashboard_summary()
  from public, anon, authenticated;
grant execute on function
  public.get_order_list(text, text, text, uuid, text, boolean, text, integer, text),
  public.get_order_group_counts(text, uuid, text, boolean, text),
  public.get_dashboard_summary()
  to authenticated;

commit;
