-- Fase 1 stok gudang: buku mutasi stok rak per SKU Produk Master.
-- Penulisan hanya melalui RPC agar saldo dan riwayat selalu berubah bersama dalam satu transaksi.
begin;

create type public.stock_movement_kind as enum ('receipt', 'issue', 'count');

create table public.stock_levels (
  sku text primary key references public.master_products (sku),
  on_hand integer not null default 0 check (on_hand >= 0),
  updated_at timestamptz not null default now()
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  sku text not null references public.stock_levels (sku),
  kind public.stock_movement_kind not null,
  quantity_delta integer not null,
  counted_quantity integer check (counted_quantity >= 0),
  balance_after integer not null check (balance_after >= 0),
  note text check (note is null or char_length(note) between 1 and 500),
  recorded_by uuid not null references public.profiles (id),
  recorded_at timestamptz not null default now(),
  check ((kind = 'count') = (counted_quantity is not null)),
  check (kind <> 'receipt' or quantity_delta > 0),
  check (kind <> 'issue' or quantity_delta < 0)
);

create index stock_movements_sku_recorded_at_idx
  on public.stock_movements (sku, recorded_at desc, id desc);

alter table public.stock_levels enable row level security;
alter table public.stock_movements enable row level security;
revoke all on public.stock_levels, public.stock_movements from public, anon, authenticated;

create function wms_private.has_warehouse_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('warehouse_admin', 'owner', 'super_admin')
  );
$$;

revoke all on function wms_private.has_warehouse_access() from public, anon, authenticated;

create function public.get_stock_levels(p_search text default null, p_offset integer default 0)
returns table (sku text, display_name text, image_url text, on_hand integer, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.sku, m.display_name, m.image_url, coalesce(l.on_hand, 0), l.updated_at
  from public.master_products m
  left join public.stock_levels l on l.sku = m.sku
  where wms_private.has_warehouse_access()
    and (m.process_in_warehouse or coalesce(l.on_hand, 0) > 0)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_stock_movements(
  p_sku text,
  p_before_recorded_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid,
  kind public.stock_movement_kind,
  quantity_delta integer,
  counted_quantity integer,
  balance_after integer,
  note text,
  recorded_at timestamptz,
  recorded_by_name text
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.quantity_delta, s.counted_quantity, s.balance_after, s.note, s.recorded_at, p.display_name
  from public.stock_movements s
  join public.profiles p on p.id = s.recorded_by
  where wms_private.has_warehouse_access()
    and s.sku = p_sku
    and (p_before_recorded_at is null or (s.recorded_at, s.id) < (p_before_recorded_at, p_before_id))
  order by s.recorded_at desc, s.id desc
  limit 21;
$$;

create function public.record_stock_movement(
  p_sku text,
  p_kind public.stock_movement_kind,
  p_quantity integer,
  p_note text default null
)
returns table (movement_id uuid, stock_on_hand integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_note text := nullif(btrim(p_note), '');
  v_current integer;
  v_delta integer;
  v_balance integer;
  v_id uuid;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  if p_kind is null or p_quantity is null or p_quantity < 0 or p_quantity > 1000000
    or (p_kind <> 'count' and p_quantity = 0) then
    raise check_violation using message = 'Stock quantity is out of range';
  end if;
  if char_length(v_note) > 500 then
    raise check_violation using message = 'Stock note is too long';
  end if;
  if not exists (
    select 1 from public.master_products m
    left join public.stock_levels l on l.sku = m.sku
    where m.sku = p_sku and (m.process_in_warehouse or coalesce(l.on_hand, 0) > 0)
  ) then
    raise no_data_found using message = 'Warehouse product was not found';
  end if;

  insert into public.stock_levels (sku) values (p_sku) on conflict do nothing;
  select l.on_hand into v_current from public.stock_levels l where l.sku = p_sku for update;

  v_delta := case p_kind
    when 'receipt' then p_quantity
    when 'issue' then -p_quantity
    else p_quantity - v_current
  end;
  v_balance := v_current + v_delta;
  if v_balance < 0 then
    raise check_violation using message = 'Stock cannot go below zero';
  end if;

  insert into public.stock_movements (sku, kind, quantity_delta, counted_quantity, balance_after, note, recorded_by)
  values (
    p_sku, p_kind, v_delta,
    case when p_kind = 'count' then p_quantity end,
    v_balance, v_note, (select auth.uid())
  )
  returning id into v_id;

  update public.stock_levels l set on_hand = v_balance, updated_at = now() where l.sku = p_sku;

  return query select v_id, v_balance;
end;
$$;

revoke all on function
  public.get_stock_levels(text, integer),
  public.get_stock_movements(text, timestamptz, uuid),
  public.record_stock_movement(text, public.stock_movement_kind, integer, text)
  from public, anon, authenticated;
grant execute on function
  public.get_stock_levels(text, integer),
  public.get_stock_movements(text, timestamptz, uuid),
  public.record_stock_movement(text, public.stock_movement_kind, integer, text)
  to authenticated;

commit;
