-- WMS-036: cetakan disimpan agar daftar berikutnya hanya berisi yang belum dicetak.
begin;

create table public.print_sheets (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('picking', 'cutting')),
  rows jsonb not null check (jsonb_typeof(rows) = 'array'),
  printed_by uuid not null references auth.users (id),
  printed_at timestamptz not null default now(),
  cancelled_by uuid references auth.users (id),
  cancelled_at timestamptz,
  check ((cancelled_by is null) = (cancelled_at is null))
);
create index print_sheets_recent_idx on public.print_sheets (kind, id desc);

create table public.print_sheet_orders (
  sheet_id bigint not null references public.print_sheets (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  content jsonb not null,
  primary key (sheet_id, order_id)
);
create index print_sheet_orders_order_idx on public.print_sheet_orders (order_id, sheet_id desc);

-- remaining: potongan yang sudah dicetak tetapi hasilnya belum dicatat.
create table public.print_sheet_cuts (
  sheet_id bigint not null references public.print_sheets (id) on delete cascade,
  sku text not null references public.master_products (sku),
  quantity integer not null check (quantity > 0),
  remaining integer not null check (remaining between 0 and quantity),
  primary key (sheet_id, sku)
);
create index print_sheet_cuts_open_idx on public.print_sheet_cuts (sku, sheet_id) where remaining > 0;

alter table public.print_sheets enable row level security;
alter table public.print_sheet_orders enable row level security;
alter table public.print_sheet_cuts enable row level security;
revoke all on public.print_sheets, public.print_sheet_orders, public.print_sheet_cuts from public, anon, authenticated;

create function wms_private.lock_print_sheets() returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('wms.print_sheets', 0));
$$;

-- Isi yang menentukan apakah kertas lama masih benar.
create function wms_private.picking_content(p_work_items jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'warehouse', (select jsonb_agg(jsonb_build_array(l.sku, l.quantity) order by l.sku) from wms_private.warehouse_lines(p_work_items) l),
    'seller', (select jsonb_agg(jsonb_build_array(l.item_key, l.quantity) order by l.item_key) from wms_private.seller_lines(p_work_items) l)
  );
$$;

create function wms_private.picking_marks()
returns table (order_id uuid, sheet_id bigint, printed_at timestamptz, changed boolean)
language sql stable security definer set search_path = '' as $$
  select distinct on (p.order_id) p.order_id, s.id, s.printed_at,
    p.content is distinct from wms_private.picking_content(o.work_items)
  from public.print_sheet_orders p
  join public.print_sheets s on s.id = p.sheet_id and s.cancelled_at is null
  join public.orders o on o.id = p.order_id
  where not exists (select 1 from public.order_packings k where k.order_id = p.order_id)
  order by p.order_id, s.id desc;
$$;

create function wms_private.open_cuts() returns table (sku text, quantity integer, printed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.sku, sum(c.remaining)::integer, max(s.printed_at)
  from public.print_sheet_cuts c join public.print_sheets s on s.id = c.sheet_id
  where c.remaining > 0 and s.cancelled_at is null
  group by c.sku;
$$;

-- Hasil potong melunasi cetakan terlama lebih dulu.
create function wms_private.settle_printed_cuts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_left integer := new.quantity;
  v_line record;
  v_used integer;
begin
  perform wms_private.lock_print_sheets();
  for v_line in
    select c.sheet_id, c.remaining from public.print_sheet_cuts c
    join public.print_sheets s on s.id = c.sheet_id
    where c.sku = new.sku and c.remaining > 0 and s.cancelled_at is null
    order by c.sheet_id
  loop
    exit when v_left = 0;
    v_used := least(v_left, v_line.remaining);
    update public.print_sheet_cuts c set remaining = c.remaining - v_used
    where c.sheet_id = v_line.sheet_id and c.sku = new.sku;
    v_left := v_left - v_used;
  end loop;
  return null;
end;
$$;
create trigger settle_printed_cuts after insert on public.production_movements
for each row when (new.from_stage is null and new.to_stage = 'cut') execute function wms_private.settle_printed_cuts();

drop function public.get_picking_list();
create function public.get_picking_list()
returns table (
  id uuid, external_order_id text, store_name text, platform public.marketplace_platform, ordered_at timestamptz,
  ship_by timestamptz, due_status text, buyer_message text, shipping_carrier text, tracking_numbers text[],
  items jsonb, seller_items jsonb, combined_orders jsonb, replaces_sheet bigint
)
language sql stable security definer set search_path = '' as $$
  with ready as materialized (
    select r.order_id, m.sheet_id from wms_private.packing_readiness() r
    left join wms_private.picking_marks() m on m.order_id = r.order_id
    where wms_private.has_warehouse_access() and r.ready and (m.order_id is null or m.changed)
  )
  select o.id, o.external_order_id, s.display_name, s.platform, o.ordered_at, o.ship_by,
    wms_private.due_status(o.ship_by, wms_private.order_status_group(s.platform, o.source_status, false), now()),
    nullif(btrim(o.buyer_message), ''), o.shipping_carrier,
    array(
      select distinct p.package->>'trackingNumber' from jsonb_array_elements(o.packages) as p(package)
      where nullif(p.package->>'trackingNumber', '') is not null order by 1
    ),
    (
      select jsonb_agg(jsonb_build_object('sku', l.sku, 'product', l.product, 'quantity', l.quantity) order by l.product, l.sku)
      from wms_private.warehouse_lines(o.work_items) l
    ),
    wms_private.seller_items(o.id, o.work_items), wms_private.combined_orders(o.id), r.sheet_id
  from ready r
  join public.orders o on o.id = r.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ship_by nulls last, o.ordered_at, o.id;
$$;

-- Kebutuhan potong dikurangi jumlah yang sudah dicetak. Pesanan yang sudah tercetak dianggap tertutup lebih dulu.
create or replace function public.get_cutting_list()
returns table (sku text, display_name text, to_cut integer, ship_by timestamptz, due_status text, orders jsonb)
language sql stable security definer set search_path = '' as $$
  with printed as materialized (
    select distinct c.sku, l.value->>'orderId' as order_id
    from public.print_sheet_cuts c
    join public.print_sheets s on s.id = c.sheet_id and s.cancelled_at is null
    cross join lateral jsonb_array_elements(s.rows) as r(value)
    cross join lateral jsonb_array_elements(r.value->'orders') as l(value)
    where c.remaining > 0 and r.value->>'sku' = c.sku
  ),
  running as (
    select a.order_id, a.sku, a.to_cut, sum(a.to_cut) over (
      partition by a.sku order by (p.order_id is null), a.ordered_at, a.order_id rows unbounded preceding
    ) as total
    from wms_private.pipeline_allocation() a
    left join printed p on p.sku = a.sku and p.order_id = a.order_id::text
    where wms_private.has_warehouse_access() and a.to_cut > 0
  ),
  pending as (
    select r.order_id, r.sku, least(r.to_cut, r.total - coalesce(c.quantity, 0))::integer as to_cut
    from running r left join wms_private.open_cuts() c on c.sku = r.sku
    where r.total > coalesce(c.quantity, 0)
  )
  select a.sku, min(m.display_name), sum(a.to_cut)::integer, min(o.ship_by),
    wms_private.due_status(min(o.ship_by), 'ready', now()),
    jsonb_agg(jsonb_build_object('orderId', o.id, 'externalOrderId', o.external_order_id, 'storeName', s.display_name, 'quantity', a.to_cut)
      order by o.ship_by nulls last, o.ordered_at, o.id)
  from pending a
  join public.orders o on o.id = a.order_id
  join public.marketplace_stores s on s.id = o.store_id
  join public.master_products m on m.sku = a.sku
  group by a.sku
  order by min(m.display_name), a.sku;
$$;

create function public.create_picking_sheet(p_order_ids uuid[]) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_rows jsonb;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform wms_private.lock_print_sheets();
  select jsonb_agg(to_jsonb(l) order by l.ship_by nulls last, l.ordered_at, l.id) into v_rows
  from public.get_picking_list() l where l.id = any (p_order_ids);
  if v_rows is null then
    raise no_data_found using message = 'Nothing left to print';
  end if;
  insert into public.print_sheets (kind, rows, printed_by) values ('picking', v_rows, (select auth.uid())) returning id into v_id;
  insert into public.print_sheet_orders (sheet_id, order_id, content)
  select v_id, o.id, wms_private.picking_content(o.work_items)
  from jsonb_array_elements(v_rows) as r(value) join public.orders o on o.id = (r.value->>'id')::uuid;
  return v_id;
end;
$$;

create function public.create_cutting_sheet() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_rows jsonb;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform wms_private.lock_print_sheets();
  select jsonb_agg(to_jsonb(l) order by l.display_name, l.sku) into v_rows from public.get_cutting_list() l;
  if v_rows is null then
    raise no_data_found using message = 'Nothing left to print';
  end if;
  insert into public.print_sheets (kind, rows, printed_by) values ('cutting', v_rows, (select auth.uid())) returning id into v_id;
  insert into public.print_sheet_cuts (sheet_id, sku, quantity, remaining)
  select v_id, r.value->>'sku', (r.value->>'to_cut')::integer, (r.value->>'to_cut')::integer
  from jsonb_array_elements(v_rows) as r(value);
  return v_id;
end;
$$;

create function public.cancel_print_sheet(p_sheet_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform wms_private.lock_print_sheets();
  update public.print_sheets set cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = p_sheet_id and cancelled_at is null;
  if not found then
    raise no_data_found using message = 'Active print sheet was not found';
  end if;
end;
$$;

create function public.get_print_sheet(p_sheet_id bigint)
returns table (id bigint, kind text, rows jsonb, printed_at timestamptz, printed_by_name text, cancelled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.rows, s.printed_at, p.display_name, s.cancelled_at
  from public.print_sheets s left join public.profiles p on p.id = s.printed_by
  where s.id = p_sheet_id and wms_private.has_warehouse_access();
$$;

-- open_quantity hanya berlaku untuk daftar potong.
create function public.get_print_sheets(p_kind text)
returns table (id bigint, printed_at timestamptz, printed_by_name text, cancelled_at timestamptz, row_count integer, open_quantity integer)
language sql stable security definer set search_path = '' as $$
  select s.id, s.printed_at, p.display_name, s.cancelled_at, jsonb_array_length(s.rows),
    (select coalesce(sum(c.remaining), 0)::integer from public.print_sheet_cuts c where c.sheet_id = s.id)
  from public.print_sheets s left join public.profiles p on p.id = s.printed_by
  where s.kind = p_kind and wms_private.has_warehouse_access()
  order by s.id desc limit 20;
$$;

create function public.get_picking_marks(p_order_ids uuid[])
returns table (order_id uuid, sheet_id bigint, printed_at timestamptz, changed boolean)
language sql stable security definer set search_path = '' as $$
  select m.* from wms_private.picking_marks() m
  where m.order_id = any (p_order_ids) and wms_private.has_warehouse_access();
$$;

create function public.get_cutting_marks()
returns table (sku text, quantity integer, printed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.* from wms_private.open_cuts() c where wms_private.has_warehouse_access();
$$;

revoke all on function wms_private.lock_print_sheets(), wms_private.picking_content(jsonb), wms_private.picking_marks(),
  wms_private.open_cuts(), wms_private.settle_printed_cuts() from public, anon, authenticated;
revoke all on function public.get_picking_list(), public.get_cutting_list(), public.create_picking_sheet(uuid[]),
  public.create_cutting_sheet(), public.cancel_print_sheet(bigint), public.get_print_sheet(bigint),
  public.get_print_sheets(text), public.get_picking_marks(uuid[]), public.get_cutting_marks() from public, anon, authenticated;
grant execute on function public.get_picking_list(), public.get_cutting_list(), public.create_picking_sheet(uuid[]),
  public.create_cutting_sheet(), public.cancel_print_sheet(bigint), public.get_print_sheet(bigint),
  public.get_print_sheets(text), public.get_picking_marks(uuid[]), public.get_cutting_marks() to authenticated;

commit;
