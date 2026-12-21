-- Fase 3: seller pemilik toko melihat stok tersedia dan status packing pesanan tokonya (ADR-011, ADR-012).
begin;

-- Satu toko dimiliki paling banyak satu seller. Satu seller dapat memiliki beberapa toko.
create table public.store_sellers (
  store_id uuid primary key references public.marketplace_stores (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  assigned_at timestamptz not null default now()
);

create index store_sellers_seller_id_idx on public.store_sellers (seller_id);

alter table public.store_sellers enable row level security;
revoke all on public.store_sellers from public, anon, authenticated;

create function wms_private.is_seller()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'seller');
$$;

create function wms_private.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'super_admin');
$$;

revoke all on function wms_private.is_seller(), wms_private.is_super_admin() from public, anon, authenticated;

-- Stok tersedia = rak + finishing − cadangan. Finishing bernilai 0 sampai alur produksi tersedia.
create function public.get_seller_stock(p_search text default null, p_offset integer default 0)
returns table (sku text, display_name text, image_url text, available integer)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  )
  select m.sku, m.display_name, m.image_url, coalesce(l.on_hand, 0) - coalesce(r.quantity, 0)
  from public.master_products m
  left join public.stock_levels l on l.sku = m.sku
  left join reserved r on r.sku = m.sku
  where (wms_private.is_seller() or wms_private.has_warehouse_access())
    and m.process_in_warehouse
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

-- p_view: 'waiting' = sudah dibayar dan belum dipacking, 'packed' = sudah dipacking, selain itu semua pesanan.
create function public.get_seller_orders(p_view text default 'waiting', p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb,
  packing_status text, packed_at timestamptz, short_quantity integer
)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select o.*, s.display_name as store_name, s.platform, k.packed_at,
      case
        when k.order_id is not null then 'packed'
        when wms_private.is_awaiting_packing(s.platform, o.source_status) then 'waiting'
        else 'other'
      end as packing_status
    from public.orders o
    join public.marketplace_stores s on s.id = o.store_id
    join public.store_sellers ss on ss.store_id = s.id and ss.seller_id = (select auth.uid())
    left join public.order_packings k on k.order_id = o.id
    where wms_private.is_seller()
  ),
  shortage as (
    select a.order_id, sum(a.short_quantity)::integer as quantity
    from wms_private.reserved_allocation() a
    where a.order_id in (select id from mine where packing_status = 'waiting')
    group by a.order_id
  )
  select m.id, m.external_order_id, m.ordered_at, m.source_status, m.store_name, m.platform,
    m.items, m.packing_status, m.packed_at, coalesce(sh.quantity, 0)
  from mine m
  left join shortage sh on sh.order_id = m.id
  where p_view not in ('waiting', 'packed') or m.packing_status = p_view
  order by
    case when p_view = 'packed' then m.packed_at end desc nulls last,
    case when p_view = 'waiting' then m.ordered_at end asc,
    m.ordered_at desc, m.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_seller_summary()
returns table (waiting_orders integer, packed_orders integer, store_count integer)
language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (where k.order_id is null and wms_private.is_awaiting_packing(s.platform, o.source_status))::integer,
    count(*) filter (where k.order_id is not null and wms_private.is_awaiting_packing(s.platform, o.source_status))::integer,
    (select count(*)::integer from public.store_sellers where seller_id = (select auth.uid()))
  from public.store_sellers ss
  join public.marketplace_stores s on s.id = ss.store_id
  left join public.orders o on o.store_id = s.id
  left join public.order_packings k on k.order_id = o.id
  where wms_private.is_seller() and ss.seller_id = (select auth.uid());
$$;

create function public.list_store_sellers()
returns table (
  store_id uuid, platform public.marketplace_platform, display_name text,
  external_shop_id text, seller_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not wms_private.is_super_admin() then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  return query
    select s.id, s.platform, s.display_name, s.external_shop_id, ss.seller_id
    from public.marketplace_stores s
    left join public.store_sellers ss on ss.store_id = s.id
    order by s.platform, s.display_name, s.id;
end;
$$;

create function public.list_seller_accounts()
returns table (id uuid, email text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not wms_private.is_super_admin() then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  return query
    select p.id, u.email::text, p.display_name
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'seller'
    order by coalesce(p.display_name, u.email::text), p.id;
end;
$$;

create function public.set_store_seller(p_store_id uuid, p_seller_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.is_super_admin() then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  if not exists (select 1 from public.marketplace_stores where id = p_store_id) then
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
$$;

revoke all on function
  public.get_seller_stock(text, integer),
  public.get_seller_orders(text, integer),
  public.get_seller_summary(),
  public.list_store_sellers(),
  public.list_seller_accounts(),
  public.set_store_seller(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.get_seller_stock(text, integer),
  public.get_seller_orders(text, integer),
  public.get_seller_summary(),
  public.list_store_sellers(),
  public.list_seller_accounts(),
  public.set_store_seller(uuid, uuid)
  to authenticated;

commit;
