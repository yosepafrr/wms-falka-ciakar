-- Fase 2: cadangan stok dari pesanan yang sudah dibayar dan antrian packing (ADR-011).
begin;

-- Status yang dianggap sudah dibayar dan menunggu dikirim. Selaraskan dengan WMS-017 dan BR-03.
create function wms_private.is_awaiting_packing(p_platform public.marketplace_platform, p_status text)
returns boolean language sql immutable set search_path = '' as $$
  select case p_platform
    when 'shopee' then p_status in ('READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP')
    when 'tiktok' then p_status in ('AWAITING_SHIPMENT', 'PARTIALLY_SHIPPING', 'AWAITING_COLLECTION')
    else false
  end;
$$;

-- Baris pesanan dengan SKU yang diproses gudang, digabung per SKU.
create function wms_private.warehouse_lines(p_items jsonb)
returns table (sku text, quantity integer, product text, variant text, image_url text)
language sql stable security definer set search_path = '' as $$
  select m.sku,
    sum((item->>'quantity')::integer)::integer,
    min(m.display_name),
    min(nullif(btrim(item->>'variant'), '')),
    coalesce(min(m.image_url), min(nullif(item->>'imageUrl', '')))
  from jsonb_array_elements(p_items) as lines(item)
  join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  where item->>'quantity' ~ '^[1-9][0-9]{0,6}$'
  group by m.sku;
$$;

create table public.order_packings (
  order_id uuid primary key references public.orders (id),
  packed_by uuid not null references public.profiles (id),
  packed_at timestamptz not null default now()
);

alter table public.order_packings enable row level security;
revoke all on public.order_packings from public, anon, authenticated;

alter table public.stock_movements add column order_id uuid references public.orders (id);
alter table public.stock_movements
  add constraint stock_movements_order_kind_check check ((kind in ('pack', 'unpack')) = (order_id is not null)),
  add constraint stock_movements_pack_check check (kind <> 'pack' or quantity_delta < 0),
  add constraint stock_movements_unpack_check check (kind <> 'unpack' or quantity_delta > 0);
create index stock_movements_order_id_idx on public.stock_movements (order_id) where order_id is not null;

-- Baris yang sedang mencadangkan stok: pesanan sudah dibayar, menunggu dikirim, dan belum dipacking di WMS.
create function wms_private.reserved_lines()
returns table (
  order_id uuid, ordered_at timestamptz, sku text, quantity integer,
  product text, variant text, image_url text
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.ordered_at, l.sku, l.quantity, l.product, l.variant, l.image_url
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral wms_private.warehouse_lines(o.items) l
  where wms_private.is_awaiting_packing(s.platform, o.source_status)
    and not exists (select 1 from public.order_packings p where p.order_id = o.id);
$$;

-- Pembagian siapa cepat dia dapat: kekurangan per baris setelah stok rak dipakai pesanan yang lebih lama.
create function wms_private.reserved_allocation()
returns table (
  order_id uuid, ordered_at timestamptz, sku text, quantity integer,
  product text, variant text, image_url text, short_quantity integer
)
language sql stable security definer set search_path = '' as $$
  select r.order_id, r.ordered_at, r.sku, r.quantity, r.product, r.variant, r.image_url,
    greatest(0, least(r.quantity, sum(r.quantity) over w - coalesce(l.on_hand, 0)))::integer
  from wms_private.reserved_lines() r
  left join public.stock_levels l on l.sku = r.sku
  window w as (partition by r.sku order by r.ordered_at, r.order_id rows between unbounded preceding and current row);
$$;

revoke all on function
  wms_private.is_awaiting_packing(public.marketplace_platform, text),
  wms_private.warehouse_lines(jsonb),
  wms_private.reserved_lines(),
  wms_private.reserved_allocation()
  from public, anon, authenticated;

drop function public.get_stock_levels(text, integer);
create function public.get_stock_levels(p_search text default null, p_offset integer default 0)
returns table (
  sku text, display_name text, image_url text,
  on_hand integer, reserved integer, available integer, updated_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  )
  select m.sku, m.display_name, m.image_url,
    coalesce(l.on_hand, 0), coalesce(r.quantity, 0),
    coalesce(l.on_hand, 0) - coalesce(r.quantity, 0),
    l.updated_at
  from public.master_products m
  left join public.stock_levels l on l.sku = m.sku
  left join reserved r on r.sku = m.sku
  where wms_private.has_warehouse_access()
    and (m.process_in_warehouse or coalesce(l.on_hand, 0) > 0 or coalesce(r.quantity, 0) > 0)
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

drop function public.get_stock_movements(text, timestamptz, uuid);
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
  recorded_by_name text,
  external_order_id text
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.quantity_delta, s.counted_quantity, s.balance_after, s.note,
    s.recorded_at, p.display_name, o.external_order_id
  from public.stock_movements s
  join public.profiles p on p.id = s.recorded_by
  left join public.orders o on o.id = s.order_id
  where wms_private.has_warehouse_access()
    and s.sku = p_sku
    and (p_before_recorded_at is null or (s.recorded_at, s.id) < (p_before_recorded_at, p_before_id))
  order by s.recorded_at desc, s.id desc
  limit 21;
$$;

create or replace function public.record_stock_movement(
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
  if p_kind is null or p_kind not in ('receipt', 'issue', 'count')
    or p_quantity is null or p_quantity < 0 or p_quantity > 1000000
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

create function public.get_packing_queue(p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb, short_quantity integer
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform,
    jsonb_agg(jsonb_build_object(
      'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
      'quantity', a.quantity, 'short', a.short_quantity
    ) order by a.sku),
    sum(a.short_quantity)::integer
  from wms_private.reserved_allocation() a
  join public.orders o on o.id = a.order_id
  join public.marketplace_stores s on s.id = o.store_id
  where wms_private.has_warehouse_access()
  group by o.id, s.id
  order by o.ordered_at, o.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_packed_orders(p_offset integer default 0)
returns table (
  id uuid, external_order_id text, source_status text, store_name text,
  platform public.marketplace_platform, packed_at timestamptz, packed_by_name text, items jsonb
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.source_status, s.display_name, s.platform,
    k.packed_at, p.display_name,
    coalesce((
      select jsonb_agg(jsonb_build_object('sku', x.sku, 'product', m.display_name, 'quantity', x.quantity) order by x.sku)
      from (
        select sm.sku, (-sum(sm.quantity_delta))::integer as quantity
        from public.stock_movements sm
        where sm.order_id = o.id
        group by sm.sku
        having -sum(sm.quantity_delta) > 0
      ) x
      join public.master_products m on m.sku = x.sku
    ), '[]'::jsonb)
  from public.order_packings k
  join public.orders o on o.id = k.order_id
  join public.marketplace_stores s on s.id = o.store_id
  join public.profiles p on p.id = k.packed_by
  where wms_private.has_warehouse_access()
  order by k.packed_at desc, o.id desc
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.pack_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_platform public.marketplace_platform;
  v_status text;
  v_items jsonb;
  v_ordered_at timestamptz;
  v_line record;
  v_on_hand integer;
  v_older integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  select s.platform, o.source_status, o.items, o.ordered_at
    into v_platform, v_status, v_items, v_ordered_at
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id
  for update of o;
  if not found then
    raise no_data_found using message = 'Order was not found';
  end if;
  if not wms_private.is_awaiting_packing(v_platform, v_status) then
    raise check_violation using message = 'Order is not awaiting packing';
  end if;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise unique_violation using message = 'Order is already packed';
  end if;
  if not exists (select 1 from wms_private.warehouse_lines(v_items)) then
    raise check_violation using message = 'Order has no warehouse items';
  end if;

  for v_line in select l.sku, l.quantity from wms_private.warehouse_lines(v_items) l order by l.sku loop
    insert into public.stock_levels (sku) values (v_line.sku) on conflict do nothing;
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
    select coalesce(sum(r.quantity), 0) into v_older
    from wms_private.reserved_lines() r
    where r.sku = v_line.sku and (r.ordered_at, r.order_id) < (v_ordered_at, p_order_id);
    if v_on_hand - v_older < v_line.quantity then
      raise check_violation using message = format('Stock is not enough for SKU %s', v_line.sku);
    end if;

    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
    values (v_line.sku, 'pack', -v_line.quantity, v_on_hand - v_line.quantity, (select auth.uid()), p_order_id);
    update public.stock_levels l set on_hand = v_on_hand - v_line.quantity, updated_at = now()
    where l.sku = v_line.sku;
  end loop;

  insert into public.order_packings (order_id, packed_by) values (p_order_id, (select auth.uid()));
end;
$$;

create function public.unpack_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  delete from public.order_packings where order_id = p_order_id;
  if not found then
    raise no_data_found using message = 'Packing was not found';
  end if;

  for v_line in
    select sm.sku, (-sum(sm.quantity_delta))::integer as quantity
    from public.stock_movements sm
    where sm.order_id = p_order_id
    group by sm.sku
    having -sum(sm.quantity_delta) > 0
    order by sm.sku
  loop
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
    values (v_line.sku, 'unpack', v_line.quantity, v_on_hand + v_line.quantity, (select auth.uid()), p_order_id);
    update public.stock_levels l set on_hand = v_on_hand + v_line.quantity, updated_at = now()
    where l.sku = v_line.sku;
  end loop;
end;
$$;

revoke all on function
  public.get_stock_levels(text, integer),
  public.get_stock_movements(text, timestamptz, uuid),
  public.get_packing_queue(integer),
  public.get_packed_orders(integer),
  public.pack_order(uuid),
  public.unpack_order(uuid)
  from public, anon, authenticated;
grant execute on function
  public.get_stock_levels(text, integer),
  public.get_stock_movements(text, timestamptz, uuid),
  public.get_packing_queue(integer),
  public.get_packed_orders(integer),
  public.pack_order(uuid),
  public.unpack_order(uuid)
  to authenticated;

commit;
