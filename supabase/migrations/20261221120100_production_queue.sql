-- Antrian produksi otomatis: potong per SKU, jahit per pesanan, finishing, lalu rak (ADR-013).
begin;

create type public.production_stage as enum ('cut', 'sewing', 'finishing');

-- Saldo per SKU di setiap tahap: cut = sudah dipotong menunggu dijahit, sewing = sedang dijahit, finishing = di finishing.
create table public.production_levels (
  sku text not null references public.master_products (sku),
  stage public.production_stage not null,
  quantity integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (sku, stage)
);

-- from_stage kosong = hasil potong baru. to_stage kosong = selesai finishing dan masuk rak.
create table public.production_movements (
  id uuid primary key default gen_random_uuid(),
  sku text not null references public.master_products (sku),
  from_stage public.production_stage,
  to_stage public.production_stage,
  quantity integer not null check (quantity > 0),
  recorded_by uuid not null references public.profiles (id),
  recorded_at timestamptz not null default now(),
  check (from_stage is not null or to_stage is not null)
);

create index production_movements_sku_recorded_at_idx on public.production_movements (sku, recorded_at desc);

alter table public.production_levels enable row level security;
alter table public.production_movements enable row level security;
revoke all on public.production_levels, public.production_movements from public, anon, authenticated;

alter table public.stock_movements
  add constraint stock_movements_finish_check check (kind <> 'finish' or quantity_delta > 0);

create function wms_private.pipeline_levels()
returns table (sku text, rak integer, finishing integer, sewing integer, cut integer)
language sql stable security definer set search_path = '' as $$
  select m.sku,
    coalesce(max(l.on_hand), 0),
    coalesce(sum(p.quantity) filter (where p.stage = 'finishing'), 0)::integer,
    coalesce(sum(p.quantity) filter (where p.stage = 'sewing'), 0)::integer,
    coalesce(sum(p.quantity) filter (where p.stage = 'cut'), 0)::integer
  from public.master_products m
  left join public.stock_levels l on l.sku = m.sku
  left join public.production_levels p on p.sku = m.sku
  group by m.sku;
$$;

-- Setiap baris dipenuhi berurutan dari pesanan terlama: rak, finishing, dijahit, dipotong, lalu sisanya antrian potong.
create function wms_private.pipeline_allocation()
returns table (
  order_id uuid, ordered_at timestamptz, sku text, quantity integer,
  product text, variant text, image_url text,
  from_rak integer, from_finishing integer, from_sewing integer, from_cut integer, to_cut integer
)
language sql stable security definer set search_path = '' as $$
  with lines as (
    select r.*,
      sum(r.quantity) over (
        partition by r.sku order by r.ordered_at, r.order_id
        rows between unbounded preceding and current row
      ) as qty_through
    from wms_private.reserved_lines() r
  ),
  banded as (
    select l.*, l.qty_through - l.quantity as qty_before,
      v.rak as b1,
      v.rak + v.finishing as b2,
      v.rak + v.finishing + v.sewing as b3,
      v.rak + v.finishing + v.sewing + v.cut as b4
    from lines l
    join wms_private.pipeline_levels() v on v.sku = l.sku
  )
  select b.order_id, b.ordered_at, b.sku, b.quantity, b.product, b.variant, b.image_url,
    greatest(0, least(b.qty_through, b.b1) - b.qty_before)::integer,
    greatest(0, least(b.qty_through, b.b2) - greatest(b.qty_before, b.b1))::integer,
    greatest(0, least(b.qty_through, b.b3) - greatest(b.qty_before, b.b2))::integer,
    greatest(0, least(b.qty_through, b.b4) - greatest(b.qty_before, b.b3))::integer,
    greatest(0, b.qty_through - greatest(b.qty_before, b.b4))::integer
  from banded b;
$$;

-- Tahap terberat dari satu baris: queue > cut > sewing > finishing > ready.
create function wms_private.line_stage(p_from_finishing integer, p_from_sewing integer, p_from_cut integer, p_to_cut integer)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_to_cut > 0 then 'queue'
    when p_from_cut > 0 then 'cut'
    when p_from_sewing > 0 then 'sewing'
    when p_from_finishing > 0 then 'finishing'
    else 'ready'
  end;
$$;

create function wms_private.stage_rank(p_stage text)
returns integer language sql immutable set search_path = '' as $$
  select case p_stage when 'queue' then 4 when 'cut' then 3 when 'sewing' then 2 when 'finishing' then 1 else 0 end;
$$;

revoke all on function
  wms_private.pipeline_levels(),
  wms_private.pipeline_allocation(),
  wms_private.line_stage(integer, integer, integer, integer),
  wms_private.stage_rank(text)
  from public, anon, authenticated;

create function public.get_production_board()
returns table (
  sku text, display_name text, image_url text,
  demand integer, rak integer, finishing integer, sewing integer, cut integer,
  to_cut integer, surplus_cut integer
)
language sql stable security definer set search_path = '' as $$
  with alloc as (
    select a.sku, sum(a.quantity)::integer as demand, sum(a.from_cut)::integer as used_cut,
      sum(a.to_cut)::integer as to_cut
    from wms_private.pipeline_allocation() a
    group by a.sku
  )
  select m.sku, m.display_name, m.image_url,
    coalesce(a.demand, 0), v.rak, v.finishing, v.sewing, v.cut,
    coalesce(a.to_cut, 0), v.cut - coalesce(a.used_cut, 0)
  from public.master_products m
  join wms_private.pipeline_levels() v on v.sku = m.sku
  left join alloc a on a.sku = m.sku
  where wms_private.has_warehouse_access()
    and (coalesce(a.demand, 0) > 0 or v.finishing > 0 or v.sewing > 0 or v.cut > 0)
  order by coalesce(a.to_cut, 0) desc, m.display_name, m.sku;
$$;

-- Antrian jahit: baris pesanan yang tertutup potongan, berurutan dari pesanan terlama.
create function public.get_sewing_queue()
returns table (
  order_id uuid, external_order_id text, ordered_at timestamptz, store_name text,
  platform public.marketplace_platform, sku text, product text, variant text, image_url text,
  quantity integer
)
language sql stable security definer set search_path = '' as $$
  select a.order_id, o.external_order_id, a.ordered_at, s.display_name, s.platform,
    a.sku, a.product, a.variant, a.image_url, a.from_cut
  from wms_private.pipeline_allocation() a
  join public.orders o on o.id = a.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where wms_private.has_warehouse_access() and a.from_cut > 0
  order by a.ordered_at, a.order_id, a.sku
  limit 200;
$$;

-- p_action: cut (catat potong), start_sewing (cut → sewing), finish_sewing (sewing → finishing), finish (finishing → rak).
create function public.record_production(p_sku text, p_action text, p_quantity integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from public.production_stage;
  v_to public.production_stage;
  v_have integer;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    raise check_violation using message = 'Production quantity is out of range';
  end if;
  case p_action
    when 'cut' then v_from := null; v_to := 'cut';
    when 'start_sewing' then v_from := 'cut'; v_to := 'sewing';
    when 'finish_sewing' then v_from := 'sewing'; v_to := 'finishing';
    when 'finish' then v_from := 'finishing'; v_to := null;
    else raise check_violation using message = 'Production action is not valid';
  end case;
  if not exists (select 1 from public.master_products m where m.sku = p_sku) then
    raise no_data_found using message = 'Warehouse product was not found';
  end if;

  if v_from is not null then
    insert into public.production_levels (sku, stage) values (p_sku, v_from) on conflict do nothing;
    select pl.quantity into v_have from public.production_levels pl
    where pl.sku = p_sku and pl.stage = v_from for update;
    if v_have < p_quantity then
      raise check_violation using message = 'Production stage does not have enough quantity';
    end if;
    update public.production_levels pl set quantity = pl.quantity - p_quantity, updated_at = now()
    where pl.sku = p_sku and pl.stage = v_from;
  end if;

  if v_to is not null then
    insert into public.production_levels (sku, stage) values (p_sku, v_to) on conflict do nothing;
    update public.production_levels pl set quantity = pl.quantity + p_quantity, updated_at = now()
    where pl.sku = p_sku and pl.stage = v_to;
  else
    insert into public.stock_levels (sku) values (p_sku) on conflict do nothing;
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = p_sku for update;
    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, note, recorded_by)
    values (p_sku, 'finish', p_quantity, v_on_hand + p_quantity, 'Selesai finishing', (select auth.uid()));
    update public.stock_levels l set on_hand = v_on_hand + p_quantity, updated_at = now() where l.sku = p_sku;
  end if;

  insert into public.production_movements (sku, from_stage, to_stage, quantity, recorded_by)
  values (p_sku, v_from, v_to, p_quantity, (select auth.uid()));
end;
$$;

-- Packing: kekurangan dihitung terhadap rak. Setiap baris membawa tahap produksinya.
create or replace function public.get_packing_queue(p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb, short_quantity integer
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform,
    jsonb_agg(jsonb_build_object(
      'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
      'quantity', a.quantity, 'short', a.quantity - a.from_rak,
      'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
    ) order by a.sku),
    sum(a.quantity - a.from_rak)::integer
  from wms_private.pipeline_allocation() a
  join public.orders o on o.id = a.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where wms_private.has_warehouse_access()
  group by o.id, s.id
  order by o.ordered_at, o.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

-- Stok tersedia = rak + finishing − cadangan (ADR-011).
create or replace function public.get_stock_levels(p_search text default null, p_offset integer default 0)
returns table (
  sku text, display_name text, image_url text,
  on_hand integer, reserved integer, available integer, updated_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  )
  select m.sku, m.display_name, m.image_url,
    v.rak, coalesce(r.quantity, 0),
    v.rak + v.finishing - coalesce(r.quantity, 0),
    l.updated_at
  from public.master_products m
  join wms_private.pipeline_levels() v on v.sku = m.sku
  left join public.stock_levels l on l.sku = m.sku
  left join reserved r on r.sku = m.sku
  where wms_private.has_warehouse_access()
    and (m.process_in_warehouse or v.rak > 0 or coalesce(r.quantity, 0) > 0)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.get_seller_stock(p_search text default null, p_offset integer default 0)
returns table (sku text, display_name text, image_url text, available integer)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  )
  select m.sku, m.display_name, m.image_url, v.rak + v.finishing - coalesce(r.quantity, 0)
  from public.master_products m
  join wms_private.pipeline_levels() v on v.sku = m.sku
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

-- Seller melihat tahap produksi pesanannya, bukan lagi jumlah kekurangan.
drop function public.get_seller_orders(text, integer);
create function public.get_seller_orders(p_view text default 'waiting', p_offset integer default 0)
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

revoke all on function
  public.get_production_board(),
  public.get_sewing_queue(),
  public.record_production(text, text, integer),
  public.get_seller_orders(text, integer)
  from public, anon, authenticated;
grant execute on function
  public.get_production_board(),
  public.get_sewing_queue(),
  public.record_production(text, text, integer),
  public.get_seller_orders(text, integer)
  to authenticated;

commit;
