-- WMS-039: daftar tim, hak akses PIC, dan catatan penjahit per barang (ADR-029).
begin;

create function wms_private.has_role(p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role::text = any (p_roles));
$$;
create function wms_private.can_manage_sewing() returns boolean
language sql stable security definer set search_path = '' as $$
  select wms_private.has_warehouse_access() or wms_private.has_role(array['pic_hanca']);
$$;
create function wms_private.can_manage_finishing() returns boolean
language sql stable security definer set search_path = '' as $$
  select wms_private.has_warehouse_access() or wms_private.has_role(array['pic_finishing']);
$$;
-- Daftar ambil barang tetap milik gudang. PIC Hanca hanya memakai daftar potong dan daftar jahit.
create function wms_private.can_use_print(p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_kind in ('cutting', 'sewing') then wms_private.can_manage_sewing() else wms_private.has_warehouse_access() end;
$$;

-- Penjahit dan tukang potong tidak masuk ke WMS, jadi cukup nama. PIC adalah akun dengan role.
create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 2 and 60),
  job text not null check (job in ('cutter', 'sewer')),
  active boolean not null default true,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
create unique index team_members_name_idx on public.team_members (job, lower(name));

alter table public.production_movements
  add column worker_id uuid references public.team_members (id),
  add column note text;
create index production_movements_worker_idx on public.production_movements (worker_id, recorded_at desc) where worker_id is not null;

-- Rincian production_levels per penjahit. sewer_id kosong = diserahkan sebelum daftar tim ada.
-- rework: bagian yang dikembalikan PIC Finishing dan belum disetor lagi.
create table public.sewer_levels (
  sku text not null references public.master_products (sku),
  stage public.production_stage not null check (stage in ('sewing', 'finishing')),
  sewer_id uuid references public.team_members (id),
  quantity integer not null default 0 check (quantity >= 0),
  rework integer not null default 0 check (rework between 0 and quantity),
  rework_note text,
  unique nulls not distinct (sku, stage, sewer_id)
);
insert into public.sewer_levels (sku, stage, quantity)
select sku, stage, quantity from public.production_levels where stage in ('sewing', 'finishing') and quantity > 0;

alter table public.team_members enable row level security;
alter table public.sewer_levels enable row level security;
revoke all on public.team_members, public.sewer_levels from public, anon, authenticated;

create function public.get_team_members()
returns table (id uuid, name text, job text, active boolean, sewing integer)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.job, t.active,
    (select coalesce(sum(l.quantity), 0)::integer from public.sewer_levels l where l.sewer_id = t.id and l.stage = 'sewing')
  from public.team_members t
  where wms_private.can_manage_sewing()
  order by t.active desc, lower(t.name);
$$;

create function public.get_team_pics()
returns table (id uuid, name text, role public.profile_role)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(btrim(p.display_name), ''), u.email::text), p.role
  from public.profiles p join auth.users u on u.id = p.id
  where wms_private.has_management_access() and p.role::text in ('pic_hanca', 'pic_finishing')
  order by 2;
$$;

create function public.add_team_member(p_name text, p_job text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Management access is required';
  end if;
  insert into public.team_members (name, job, created_by) values (btrim(p_name), p_job, (select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;

create function public.update_team_member(p_id uuid, p_name text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Management access is required';
  end if;
  update public.team_members set name = btrim(p_name), active = p_active where id = p_id;
  if not found then
    raise no_data_found using message = 'Team member was not found';
  end if;
end;
$$;

create function public.get_sewer_levels()
returns table (
  sku text, display_name text, image_url text, stage public.production_stage, sewer_id uuid, sewer_name text,
  quantity integer, rework integer, rework_note text
)
language sql stable security definer set search_path = '' as $$
  select l.sku, m.display_name, m.image_url, l.stage, l.sewer_id, t.name, l.quantity, l.rework, l.rework_note
  from public.sewer_levels l
  join public.master_products m on m.sku = l.sku
  left join public.team_members t on t.id = l.sewer_id
  where l.quantity > 0
    and case when l.stage = 'sewing' then wms_private.can_manage_sewing() else wms_private.can_manage_finishing() end
  order by lower(t.name) nulls last, m.display_name, l.sku;
$$;

drop function public.record_production(text, text, integer);
create function public.record_production(
  p_sku text, p_action text, p_quantity integer, p_worker_id uuid default null, p_note text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from public.production_stage;
  v_to public.production_stage;
  v_job text;
  v_have integer;
  v_on_hand integer;
  v_note text := nullif(btrim(p_note), '');
begin
  if not (case when p_action in ('finish', 'rework') then wms_private.can_manage_finishing() else wms_private.can_manage_sewing() end) then
    raise insufficient_privilege using message = 'Production access is required';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    raise check_violation using message = 'Production quantity is out of range';
  end if;
  case p_action
    when 'cut' then v_from := null; v_to := 'cut'; v_job := 'cutter';
    when 'start_sewing' then v_from := 'cut'; v_to := 'sewing'; v_job := 'sewer';
    when 'finish_sewing' then v_from := 'sewing'; v_to := 'finishing';
    when 'finish' then v_from := 'finishing'; v_to := null;
    when 'rework' then v_from := 'finishing'; v_to := 'sewing';
    else raise check_violation using message = 'Production action is not valid';
  end case;
  if p_action = 'rework' and (v_note is null or char_length(v_note) not between 3 and 200) then
    raise check_violation using message = 'Rework reason is required';
  end if;
  if not exists (select 1 from public.master_products m where m.sku = p_sku) then
    raise no_data_found using message = 'Warehouse product was not found';
  end if;
  if v_job is not null then
    perform 1 from public.team_members t where t.id = p_worker_id and t.job = v_job and t.active for share;
    if not found then
      raise check_violation using message = 'Active team member is required';
    end if;
  end if;
  -- Setor dan perbaikan bergerak berlawanan arah, jadi satu SKU diproses bergiliran.
  perform pg_advisory_xact_lock(hashtextextended('wms.production:' || p_sku, 0));

  if v_from in ('sewing', 'finishing') then
    update public.sewer_levels l set quantity = l.quantity - p_quantity, rework = greatest(0, l.rework - p_quantity),
      rework_note = case when l.rework > p_quantity then l.rework_note end
    where l.sku = p_sku and l.stage = v_from and l.sewer_id is not distinct from p_worker_id and l.quantity >= p_quantity;
    if not found then
      raise check_violation using message = 'Production stage does not have enough quantity';
    end if;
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

  if v_to in ('sewing', 'finishing') then
    insert into public.sewer_levels as l (sku, stage, sewer_id, quantity, rework, rework_note)
    values (p_sku, v_to, p_worker_id, p_quantity, case when p_action = 'rework' then p_quantity else 0 end,
      case when p_action = 'rework' then v_note end)
    on conflict (sku, stage, sewer_id) do update set quantity = l.quantity + excluded.quantity,
      rework = l.rework + excluded.rework, rework_note = coalesce(excluded.rework_note, l.rework_note);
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

  insert into public.production_movements (sku, from_stage, to_stage, quantity, recorded_by, worker_id, note)
  values (p_sku, v_from, v_to, p_quantity, (select auth.uid()), p_worker_id, v_note);
end;
$$;

-- Barang yang dikembalikan untuk diperbaiki bukan penyerahan baru, jadi tidak melunasi daftar jahit.
drop trigger settle_printed_cuts on public.production_movements;
create trigger settle_printed_cuts after insert on public.production_movements
for each row when (new.to_stage = 'cut' or (new.from_stage = 'cut' and new.to_stage = 'sewing'))
execute function wms_private.settle_printed_cuts();

-- Fungsi berikut hanya berubah pada pemeriksaan aksesnya.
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
  where wms_private.can_manage_sewing()
  order by l.queued_at, o.ordered_at, l.order_id, l.sku
  limit 200;
$$;

create or replace function public.get_sewing_list()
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
    where wms_private.can_manage_sewing()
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

create or replace function public.create_sewing_sheet() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_rows jsonb;
begin
  if not wms_private.can_manage_sewing() then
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
    where wms_private.can_manage_sewing() and a.to_cut > 0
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

create or replace function public.create_cutting_sheet() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_rows jsonb;
begin
  if not wms_private.can_manage_sewing() then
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

create or replace function public.get_cutting_marks()
returns table (sku text, quantity integer, printed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.* from wms_private.open_prints('cutting') c where wms_private.can_manage_sewing();
$$;

create or replace function public.get_production_board()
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
  where (wms_private.can_manage_sewing() or wms_private.can_manage_finishing())
    and (coalesce(a.demand, 0) > 0 or v.finishing > 0 or v.sewing > 0 or v.cut > 0)
  order by coalesce(a.to_cut, 0) desc, m.display_name, m.sku;
$$;

create or replace function public.get_print_sheet(p_sheet_id bigint)
returns table (id bigint, kind text, rows jsonb, printed_at timestamptz, printed_by_name text, cancelled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.rows, s.printed_at, p.display_name, s.cancelled_at
  from public.print_sheets s left join public.profiles p on p.id = s.printed_by
  where s.id = p_sheet_id and wms_private.can_use_print(s.kind);
$$;

create or replace function public.get_print_sheets(p_kind text)
returns table (id bigint, printed_at timestamptz, printed_by_name text, cancelled_at timestamptz, row_count integer, open_quantity integer)
language sql stable security definer set search_path = '' as $$
  select s.id, s.printed_at, p.display_name, s.cancelled_at, jsonb_array_length(s.rows),
    (select coalesce(sum(c.remaining), 0)::integer from public.print_sheet_cuts c where c.sheet_id = s.id)
  from public.print_sheets s left join public.profiles p on p.id = s.printed_by
  where s.kind = p_kind and wms_private.can_use_print(s.kind)
  order by s.id desc limit 20;
$$;

create or replace function public.cancel_print_sheet(p_sheet_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.can_manage_sewing() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform wms_private.lock_print_sheets();
  update public.print_sheets set cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = p_sheet_id and cancelled_at is null and wms_private.can_use_print(kind);
  if not found then
    raise no_data_found using message = 'Active print sheet was not found';
  end if;
end;
$$;

create or replace function public.get_print_sheet_checks(p_sheet_id bigint)
returns table (sku text, order_id uuid, checked_at timestamptz, checked_by_name text)
language sql stable security definer set search_path = '' as $$
  select c.sku, c.order_id, c.checked_at, p.display_name
  from public.print_sheet_checks c join public.print_sheets s on s.id = c.sheet_id left join public.profiles p on p.id = c.checked_by
  where c.sheet_id = p_sheet_id and wms_private.can_use_print(s.kind);
$$;

create or replace function public.set_print_sheet_check(p_sheet_id bigint, p_sku text, p_checked boolean, p_order_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.can_manage_sewing() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform 1 from public.print_sheets s
  where s.id = p_sheet_id and s.cancelled_at is null and wms_private.can_use_print(s.kind) and exists (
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

revoke all on function wms_private.has_role(text[]), wms_private.can_manage_sewing(), wms_private.can_manage_finishing(),
  wms_private.can_use_print(text) from public, anon, authenticated;
revoke all on function public.get_team_members(), public.get_team_pics(), public.add_team_member(text, text),
  public.update_team_member(uuid, text, boolean), public.get_sewer_levels(),
  public.record_production(text, text, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.get_team_members(), public.get_team_pics(), public.add_team_member(text, text),
  public.update_team_member(uuid, text, boolean), public.get_sewer_levels(),
  public.record_production(text, text, integer, uuid, text) to authenticated;

commit;
