-- WMS-038: daftar jahit per pesanan, dengan cetakan dan centang seperti daftar potong.
begin;

alter table public.print_sheets drop constraint print_sheets_kind_check;
alter table public.print_sheets add constraint print_sheets_kind_check check (kind in ('picking', 'cutting', 'sewing'));

-- print_sheet_cuts kini juga menyimpan potongan di daftar jahit yang belum dicatat mulai dijahit.
create function wms_private.open_prints(p_kind text) returns table (sku text, quantity integer, printed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.sku, sum(c.remaining)::integer, max(s.printed_at)
  from public.print_sheet_cuts c join public.print_sheets s on s.id = c.sheet_id
  where c.remaining > 0 and s.kind = p_kind and s.cancelled_at is null
  group by c.sku;
$$;

create or replace function public.get_cutting_list()
returns table (sku text, display_name text, to_cut integer, ship_by timestamptz, due_status text, orders jsonb)
language sql stable security definer set search_path = '' as $$
  with printed as materialized (
    select distinct c.sku, l.value->>'orderId' as order_id
    from public.print_sheet_cuts c
    join public.print_sheets s on s.id = c.sheet_id and s.kind = 'cutting' and s.cancelled_at is null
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
    from running r left join wms_private.open_prints('cutting') c on c.sku = r.sku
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

create or replace function public.get_cutting_marks()
returns table (sku text, quantity integer, printed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.* from wms_private.open_prints('cutting') c where wms_private.has_warehouse_access();
$$;
drop function wms_private.open_cuts();

-- Hasil potong melunasi daftar potong, mulai jahit melunasi daftar jahit. Cetakan terlama lebih dulu.
create or replace function wms_private.settle_printed_cuts() returns trigger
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
      and s.kind = case when new.to_stage = 'cut' then 'cutting' else 'sewing' end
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
drop trigger settle_printed_cuts on public.production_movements;
create trigger settle_printed_cuts after insert on public.production_movements
for each row when (new.to_stage in ('cut', 'sewing')) execute function wms_private.settle_printed_cuts();

-- Potongan yang menunggu dijahit per pesanan. queued_at mengikuti giliran stok, jadi pesanan yang didahulukan naik.
create function wms_private.sewing_lines()
returns table (
  order_id uuid, sku text, product text, variant text, image_url text, quantity integer, queued_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select s.order_id, s.sku, min(s.product), min(s.variant), min(s.image_url), sum(s.from_cut)::integer, min(o.ordered_at)
  from wms_private.stock_segments() s join public.orders o on o.id = s.slot_order_id
  where s.from_cut > 0
  group by s.order_id, s.sku;
$$;

create or replace function public.get_sewing_queue()
returns table (
  order_id uuid, external_order_id text, ordered_at timestamptz, store_name text,
  platform public.marketplace_platform, sku text, product text, variant text, image_url text,
  quantity integer
)
language sql stable security definer set search_path = '' as $$
  select l.order_id, o.external_order_id, o.ordered_at, s.display_name, s.platform,
    l.sku, l.product, l.variant, l.image_url, l.quantity
  from wms_private.sewing_lines() l
  join public.orders o on o.id = l.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where wms_private.has_warehouse_access()
  order by l.queued_at, o.ordered_at, l.order_id, l.sku
  limit 200;
$$;

-- Antrian jahit dikurangi jumlah yang sudah dicetak. Pesanan yang sudah tercetak dianggap tertutup lebih dulu.
create function public.get_sewing_list()
returns table (
  order_id uuid, external_order_id text, store_name text, sku text, product text, variant text, quantity integer,
  ship_by timestamptz, due_status text
)
language sql stable security definer set search_path = '' as $$
  with printed as materialized (
    select distinct c.sku, r.value->>'order_id' as order_id
    from public.print_sheet_cuts c
    join public.print_sheets s on s.id = c.sheet_id and s.kind = 'sewing' and s.cancelled_at is null
    cross join lateral jsonb_array_elements(s.rows) as r(value)
    where c.remaining > 0 and r.value->>'sku' = c.sku
  ),
  running as (
    select l.*, sum(l.quantity) over (
      partition by l.sku order by (p.order_id is null), l.queued_at, o.ordered_at, l.order_id rows unbounded preceding
    ) as total
    from wms_private.sewing_lines() l
    join public.orders o on o.id = l.order_id
    left join printed p on p.sku = l.sku and p.order_id = l.order_id::text
    where wms_private.has_warehouse_access()
  )
  select r.order_id, o.external_order_id, s.display_name, r.sku, r.product, r.variant,
    least(r.quantity, r.total - coalesce(c.quantity, 0))::integer, o.ship_by,
    wms_private.due_status(o.ship_by, 'ready', now())
  from running r
  join public.orders o on o.id = r.order_id
  join public.marketplace_stores s on s.id = o.store_id
  left join wms_private.open_prints('sewing') c on c.sku = r.sku
  where r.total > coalesce(c.quantity, 0)
  order by r.queued_at, o.ordered_at, r.order_id, r.sku;
$$;

create function public.create_sewing_sheet() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_rows jsonb;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform wms_private.lock_print_sheets();
  select jsonb_agg(to_jsonb(l) - 'position' order by l.position) into v_rows
  from (select q.*, row_number() over () as position from public.get_sewing_list() q) l;
  if v_rows is null then
    raise no_data_found using message = 'Nothing left to print';
  end if;
  insert into public.print_sheets (kind, rows, printed_by) values ('sewing', v_rows, (select auth.uid())) returning id into v_id;
  insert into public.print_sheet_cuts (sheet_id, sku, quantity, remaining)
  select v_id, r.value->>'sku', sum((r.value->>'quantity')::integer), sum((r.value->>'quantity')::integer)
  from jsonb_array_elements(v_rows) as r(value) group by r.value->>'sku';
  return v_id;
end;
$$;

-- SKU yang sama bisa ada di beberapa pesanan pada daftar jahit, jadi centangnya juga memuat pesanan.
alter table public.print_sheet_checks drop constraint print_sheet_checks_pkey;
alter table public.print_sheet_checks add column order_id uuid references public.orders (id) on delete cascade;
alter table public.print_sheet_checks add constraint print_sheet_checks_line_key unique nulls not distinct (sheet_id, sku, order_id);

drop function public.get_print_sheet_checks(bigint);
create function public.get_print_sheet_checks(p_sheet_id bigint)
returns table (sku text, order_id uuid, checked_at timestamptz, checked_by_name text)
language sql stable security definer set search_path = '' as $$
  select c.sku, c.order_id, c.checked_at, p.display_name
  from public.print_sheet_checks c left join public.profiles p on p.id = c.checked_by
  where c.sheet_id = p_sheet_id and wms_private.has_warehouse_access();
$$;

-- p_order_id hanya diisi untuk daftar jahit.
drop function public.set_print_sheet_check(bigint, text, boolean);
create function public.set_print_sheet_check(p_sheet_id bigint, p_sku text, p_checked boolean, p_order_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform 1 from public.print_sheets s
  where s.id = p_sheet_id and s.cancelled_at is null and exists (
    select 1 from jsonb_array_elements(s.rows) as r(value)
    where case s.kind
      when 'picking' then p_order_id is null and r.value->'items' @> jsonb_build_array(jsonb_build_object('sku', p_sku))
      when 'cutting' then p_order_id is null and r.value->>'sku' = p_sku
      else r.value->>'sku' = p_sku and r.value->>'order_id' = p_order_id::text
    end
  )
  for share of s;
  if not found then
    raise no_data_found using message = 'Active print sheet was not found';
  end if;
  if p_checked then
    insert into public.print_sheet_checks (sheet_id, sku, order_id, checked_by)
    values (p_sheet_id, p_sku, p_order_id, (select auth.uid()))
    on conflict do nothing;
  else
    delete from public.print_sheet_checks c
    where c.sheet_id = p_sheet_id and c.sku = p_sku and c.order_id is not distinct from p_order_id;
  end if;
end;
$$;

revoke all on function wms_private.open_prints(text), wms_private.sewing_lines() from public, anon, authenticated;
revoke all on function public.get_sewing_list(), public.create_sewing_sheet(), public.get_print_sheet_checks(bigint),
  public.set_print_sheet_check(bigint, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.get_sewing_list(), public.create_sewing_sheet(), public.get_print_sheet_checks(bigint),
  public.set_print_sheet_check(bigint, text, boolean, uuid) to authenticated;

commit;
