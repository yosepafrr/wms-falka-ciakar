-- WMS-034: dahulukan pesanan memakai stok yang disimpan untuk pesanan lain yang belum lengkap (ADR-028).
begin;

create table public.order_priorities (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  reason text not null check (char_length(reason) between 3 and 500),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz
);
create index order_priorities_order_id_idx on public.order_priorities (order_id);

create table public.order_priority_sources (
  priority_id uuid not null references public.order_priorities (id),
  from_order_id uuid not null references public.orders (id),
  sku text not null,
  quantity integer not null check (quantity > 0),
  primary key (priority_id, from_order_id, sku)
);
create index order_priority_sources_from_idx on public.order_priority_sources (from_order_id);

-- Giliran stok yang ditukar. Barang tanpa baris di sini memakai giliran pesanannya sendiri.
-- ahead = giliran didapat karena didahulukan. Selain itu giliran diterima sebagai penukar.
create table public.order_stock_slots (
  order_id uuid not null references public.orders (id),
  sku text not null,
  slot_order_id uuid not null references public.orders (id),
  quantity integer not null check (quantity > 0),
  ahead boolean not null,
  moved_at timestamptz not null default clock_timestamp(),
  primary key (order_id, sku, slot_order_id),
  check (order_id <> slot_order_id)
);
create index order_stock_slots_slot_idx on public.order_stock_slots (slot_order_id, sku);

alter table public.order_priorities enable row level security;
alter table public.order_priority_sources enable row level security;
alter table public.order_stock_slots enable row level security;
revoke all on public.order_priorities, public.order_priority_sources, public.order_stock_slots
  from public, anon, authenticated;

create function wms_private.stock_segments()
returns table (
  order_id uuid, ordered_at timestamptz, sku text, product text, variant text, image_url text,
  slot_order_id uuid, quantity integer,
  from_rak integer, from_finishing integer, from_sewing integer, from_cut integer, to_cut integer
)
language sql stable security definer set search_path = '' as $$
  with lines as materialized (
    select * from wms_private.reserved_lines()
  ),
  moved as materialized (
    -- Jumlah pesanan dapat berkurang karena koreksi, jadi giliran dibatasi jumlah terbaru.
    select l.order_id, l.sku, m.slot_order_id, m.ahead, m.moved_at,
      greatest(0, least(m.quantity, l.quantity - coalesce(sum(m.quantity) over (
        partition by m.order_id, m.sku order by m.ahead desc, m.moved_at, m.slot_order_id
        rows between unbounded preceding and 1 preceding
      ), 0)))::integer as quantity
    from lines l join public.order_stock_slots m on m.order_id = l.order_id and m.sku = l.sku
  ),
  segments as (
    select l.*, m.slot_order_id, o.ordered_at as slot_at, m.quantity as units,
      case when m.ahead then 0 else 2 end as place, m.moved_at
    from moved m
    join lines l on l.order_id = m.order_id and l.sku = m.sku
    join public.orders o on o.id = m.slot_order_id
    where m.quantity > 0
    union all
    select l.*, l.order_id, l.ordered_at, l.quantity - coalesce(t.quantity, 0), 1, null
    from lines l
    left join (select m.order_id, m.sku, sum(m.quantity)::integer as quantity from moved m group by m.order_id, m.sku) t
      on t.order_id = l.order_id and t.sku = l.sku
    where l.quantity > coalesce(t.quantity, 0)
  ),
  running as (
    select s.*, sum(s.units) over (
      partition by s.sku order by s.slot_at, s.slot_order_id, s.place, s.moved_at, s.order_id
      rows between unbounded preceding and current row
    ) as qty_through
    from segments s
  ),
  banded as (
    select r.*, r.qty_through - r.units as qty_before,
      v.rak as b1,
      v.rak + v.finishing as b2,
      v.rak + v.finishing + v.sewing as b3,
      v.rak + v.finishing + v.sewing + v.cut as b4
    from running r join wms_private.pipeline_levels() v on v.sku = r.sku
  )
  select b.order_id, b.ordered_at, b.sku, b.product, b.variant, b.image_url, b.slot_order_id, b.units,
    greatest(0, least(b.qty_through, b.b1) - b.qty_before)::integer,
    greatest(0, least(b.qty_through, b.b2) - greatest(b.qty_before, b.b1))::integer,
    greatest(0, least(b.qty_through, b.b3) - greatest(b.qty_before, b.b2))::integer,
    greatest(0, least(b.qty_through, b.b4) - greatest(b.qty_before, b.b3))::integer,
    greatest(0, b.qty_through - greatest(b.qty_before, b.b4))::integer
  from banded b;
$$;

create or replace function wms_private.pipeline_allocation()
returns table (
  order_id uuid, ordered_at timestamptz, sku text, quantity integer, product text, variant text, image_url text,
  from_rak integer, from_finishing integer, from_sewing integer, from_cut integer, to_cut integer
)
language sql stable security definer set search_path = '' as $$
  select s.order_id, min(s.ordered_at), s.sku, sum(s.quantity)::integer, min(s.product), min(s.variant), min(s.image_url),
    sum(s.from_rak)::integer, sum(s.from_finishing)::integer, sum(s.from_sewing)::integer,
    sum(s.from_cut)::integer, sum(s.to_cut)::integer
  from wms_private.stock_segments() s
  group by s.order_id, s.sku;
$$;

-- Stok hanya diambil dari pesanan yang belum lengkap. Batas kirim paling longgar diambil lebih dulu.
create function wms_private.priority_plan(p_order_id uuid)
returns table (sku text, product text, to_slot uuid, from_order_id uuid, from_slot uuid, quantity integer)
language sql stable security definer set search_path = '' as $$
  with segments as materialized (
    select * from wms_private.stock_segments()
  ),
  needs as (
    select s.sku, s.product, s.slot_order_id, s.quantity - s.from_rak as units,
      sum(s.quantity - s.from_rak) over (partition by s.sku order by s.slot_order_id) as through
    from segments s
    where s.order_id = p_order_id and s.quantity > s.from_rak
  ),
  donors as (
    select s.sku, s.order_id, s.slot_order_id, s.from_rak as units,
      sum(s.from_rak) over (
        partition by s.sku
        order by coalesce(o.ship_by, 'infinity') desc, o.ordered_at desc, o.id, s.slot_order_id
      ) as through
    from segments s
    join wms_private.packing_readiness() r on r.order_id = s.order_id and not r.goods_ready
    join public.orders o on o.id = s.order_id
    where s.order_id <> p_order_id and s.from_rak > 0
      and not wms_private.combined_orders(p_order_id) @> jsonb_build_array(jsonb_build_object('id', s.order_id))
  )
  select n.sku, n.product, n.slot_order_id, d.order_id, d.slot_order_id,
    (least(n.through, d.through) - greatest(n.through - n.units, d.through - d.units))::integer
  from needs n
  join donors d on d.sku = n.sku
    and least(n.through, d.through) > greatest(n.through - n.units, d.through - d.units);
$$;

-- null = pesanan dapat didahulukan.
create function wms_private.priority_blocker(p_order_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when r.order_id is null then 'not_waiting'
    when r.goods_ready then 'ready'
    when exists (
      select 1 from public.orders o
      cross join lateral jsonb_array_elements(wms_private.seller_items(o.id, o.work_items)) as i(item)
      where o.id = p_order_id and i.item->>'receivedAt' is null
    ) then 'seller_goods'
    when exists (
      select 1 from jsonb_array_elements(wms_private.combined_orders(p_order_id)) as c(other)
      join wms_private.packing_readiness() x on x.order_id = (c.other->>'id')::uuid and not x.goods_ready
    ) then 'combined'
    when (select sum(a.quantity - a.from_rak) from wms_private.pipeline_allocation() a where a.order_id = p_order_id)
      > (select coalesce(sum(p.quantity), 0) from wms_private.priority_plan(p_order_id) p) then 'no_stock'
  end
  from (select 1) as one
  left join wms_private.packing_readiness() r on r.order_id = p_order_id;
$$;

create function wms_private.move_stock_slot(
  p_order_id uuid, p_sku text, p_from_slot uuid, p_to_slot uuid, p_quantity integer, p_ahead boolean
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_from_slot <> p_order_id then
    delete from public.order_stock_slots
      where order_id = p_order_id and sku = p_sku and slot_order_id = p_from_slot and quantity <= p_quantity;
    if not found then
      update public.order_stock_slots set quantity = quantity - p_quantity
        where order_id = p_order_id and sku = p_sku and slot_order_id = p_from_slot;
    end if;
  end if;
  if p_to_slot <> p_order_id then
    insert into public.order_stock_slots (order_id, sku, slot_order_id, quantity, ahead)
      values (p_order_id, p_sku, p_to_slot, p_quantity, p_ahead)
    on conflict (order_id, sku, slot_order_id) do update
      set quantity = order_stock_slots.quantity + excluded.quantity;
  end if;
end;
$$;

-- Kembalikan giliran yang didapat kepada pesanan yang memegang giliran asli pesanan ini.
create function wms_private.release_priority(p_order_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_slot record;
  v_holder record;
  v_left integer;
  v_units integer;
begin
  perform pg_advisory_xact_lock(hashtext('wms:order-priority'));
  for v_slot in
    select * from public.order_stock_slots where order_id = p_order_id and ahead order by sku, moved_at desc, slot_order_id
  loop
    v_left := v_slot.quantity;
    delete from public.order_stock_slots
      where order_id = p_order_id and sku = v_slot.sku and slot_order_id = v_slot.slot_order_id;
    for v_holder in
      select h.order_id, h.quantity from public.order_stock_slots h
      where h.slot_order_id = p_order_id and h.sku = v_slot.sku
      order by (h.order_id = v_slot.slot_order_id) desc, h.moved_at desc, h.order_id
    loop
      exit when v_left = 0;
      v_units := least(v_left, v_holder.quantity);
      perform wms_private.move_stock_slot(
        v_holder.order_id, v_slot.sku, p_order_id, v_slot.slot_order_id, v_units, false
      );
      v_left := v_left - v_units;
    end loop;
  end loop;
  update public.order_priorities set cancelled_at = now(), cancelled_by = p_user_id
    where order_id = p_order_id and cancelled_at is null;
end;
$$;

-- Pesanan yang batal atau keluar dari antrian tanpa dipacking melepas giliran yang didapat.
create function wms_private.release_priority_on_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.order_priorities where order_id = new.id and cancelled_at is null)
    and not exists (select 1 from public.order_packings where order_id = new.id)
    and not wms_private.is_awaiting_packing(
      (select platform from public.marketplace_stores where id = new.store_id), new.source_status
    ) then
    perform wms_private.release_priority(new.id, null);
  end if;
  return null;
end;
$$;
create trigger release_priority_on_status
  after update of source_status on public.orders
  for each row when (old.source_status is distinct from new.source_status)
  execute function wms_private.release_priority_on_status();

create function public.get_priority_preview(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'blocker', wms_private.priority_blocker(p_order_id),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orderId', o.id, 'externalOrderId', o.external_order_id, 'storeName', s.display_name,
        'sameStore', o.store_id = t.store_id, 'orderedAt', o.ordered_at, 'shipBy', o.ship_by,
        'items', g.items,
        'missing', coalesce((
          select jsonb_agg(jsonb_build_object(
            'product', a.product, 'quantity', a.quantity - a.from_rak,
            'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
          ) order by a.product, a.sku)
          from wms_private.pipeline_allocation() a where a.order_id = o.id and a.quantity > a.from_rak
        ), '[]'::jsonb)
      ) order by o.ordered_at, o.id)
      from (
        select i.from_order_id, jsonb_agg(jsonb_build_object('product', i.product, 'sku', i.sku, 'quantity', i.quantity)
          order by i.product, i.sku) as items
        from (
          select p.from_order_id, p.sku, min(p.product) as product, sum(p.quantity)::integer as quantity
          from wms_private.priority_plan(p_order_id) p group by p.from_order_id, p.sku
        ) i
        group by i.from_order_id
      ) g
      join public.orders o on o.id = g.from_order_id
      join public.marketplace_stores s on s.id = o.store_id
    ), '[]'::jsonb)
  )
  from public.orders t
  where t.id = p_order_id and wms_private.has_warehouse_access();
$$;

create function public.prioritize_order(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_blocker text;
  v_priority uuid;
  v_plan jsonb;
  v_move record;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  if char_length(v_reason) not between 3 and 500 then
    raise check_violation using message = 'Reason is required';
  end if;

  perform pg_advisory_xact_lock(hashtext('wms:order-priority'));
  -- Packing dan mutasi stok SKU ini menunggu sampai giliran selesai ditukar.
  perform 1 from public.stock_levels l
    where l.sku in (select a.sku from wms_private.pipeline_allocation() a where a.order_id = p_order_id)
    order by l.sku for update;

  v_blocker := wms_private.priority_blocker(p_order_id);
  if v_blocker is not null then
    raise check_violation using message = 'Priority blocked: ' || v_blocker;
  end if;

  select jsonb_agg(to_jsonb(p)) into v_plan from wms_private.priority_plan(p_order_id) p;
  insert into public.order_priorities (order_id, reason, created_by)
    values (p_order_id, v_reason, (select auth.uid())) returning id into v_priority;
  insert into public.order_priority_sources (priority_id, from_order_id, sku, quantity)
    select v_priority, m.from_order_id, m.sku, sum(m.quantity)
    from jsonb_to_recordset(v_plan) as m(sku text, from_order_id uuid, quantity integer)
    group by m.from_order_id, m.sku;
  for v_move in
    select * from jsonb_to_recordset(v_plan)
      as m(sku text, to_slot uuid, from_order_id uuid, from_slot uuid, quantity integer)
  loop
    perform wms_private.move_stock_slot(p_order_id, v_move.sku, v_move.to_slot, v_move.from_slot, v_move.quantity, true);
    perform wms_private.move_stock_slot(v_move.from_order_id, v_move.sku, v_move.from_slot, v_move.to_slot, v_move.quantity, false);
  end loop;

  if not exists (select 1 from wms_private.packing_readiness() r where r.order_id = p_order_id and r.ready) then
    raise check_violation using message = 'Priority blocked: no_stock';
  end if;
end;
$$;

create function public.cancel_order_priority(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform 1 from public.orders where id = p_order_id for update;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise unique_violation using message = 'Order is already packed';
  end if;
  if not exists (select 1 from public.order_priorities where order_id = p_order_id and cancelled_at is null) then
    raise no_data_found using message = 'Priority was not found';
  end if;
  perform wms_private.release_priority(p_order_id, (select auth.uid()));
end;
$$;

-- direction: 'taken' = pesanan ini didahulukan, 'given' = stoknya dipakai pesanan lain.
create function wms_private.order_priority_notes(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'direction', n.direction, 'reason', p.reason, 'byName', u.display_name,
    'createdAt', p.created_at, 'cancelledAt', p.cancelled_at, 'orders', n.orders
  ) order by p.created_at desc, p.id), '[]'::jsonb)
  from (
    select g.priority_id, g.direction, jsonb_agg(jsonb_build_object(
      'orderId', o.id, 'externalOrderId', o.external_order_id, 'storeName', s.display_name, 'items', g.items
    ) order by o.ordered_at, o.id) as orders
    from (
      select f.priority_id, case when p.order_id = p_order_id then 'taken' else 'given' end as direction,
        case when p.order_id = p_order_id then f.from_order_id else p.order_id end as other_id,
        jsonb_agg(jsonb_build_object('product', coalesce(m.display_name, f.sku), 'quantity', f.quantity) order by f.sku) as items
      from public.order_priority_sources f
      join public.order_priorities p on p.id = f.priority_id
      left join public.master_products m on m.sku = f.sku
      where p.order_id = p_order_id or f.from_order_id = p_order_id
      group by f.priority_id, p.order_id, f.from_order_id
    ) g
    join public.orders o on o.id = g.other_id
    join public.marketplace_stores s on s.id = o.store_id
    group by g.priority_id, g.direction
  ) n
  join public.order_priorities p on p.id = n.priority_id
  left join public.profiles u on u.id = p.created_by;
$$;

create function public.get_order_priorities(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when wms_private.has_warehouse_access() then wms_private.order_priority_notes(p_order_id) end;
$$;

-- Seller melihat alasan dan barangnya, tanpa nomor pesanan atau nama toko lain.
create function public.get_seller_priority_notes()
returns table (id uuid, order_id uuid, reason text, created_at timestamptz, items jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, o.id, p.reason, p.created_at,
    jsonb_agg(jsonb_build_object('product', coalesce(m.display_name, f.sku), 'quantity', f.quantity) order by f.sku)
  from public.order_priority_sources f
  join public.order_priorities p on p.id = f.priority_id and p.cancelled_at is null
  join public.orders o on o.id = f.from_order_id
  join public.marketplace_stores s on s.id = o.store_id
  join public.store_sellers ss on ss.store_id = o.store_id and ss.seller_id = (select auth.uid())
  left join public.master_products m on m.sku = f.sku
  where wms_private.is_seller() and wms_private.is_awaiting_packing(s.platform, o.source_status)
    and not exists (select 1 from public.order_packings k where k.order_id = o.id)
  group by p.id, o.id;
$$;

drop function public.get_packing_queue(integer, text);
create function public.get_packing_queue(p_offset integer default 0, p_view text default 'all')
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, store_name text,
  platform public.marketplace_platform, items jsonb, short_quantity integer, combined_orders jsonb,
  seller_items jsonb, ready boolean, ship_by timestamptz, due_status text, priorities jsonb
)
language sql stable security definer set search_path = '' as $$
  with queue as materialized (
    select r.order_id, r.ready
    from wms_private.packing_readiness() r
    where wms_private.has_warehouse_access()
      and case p_view when 'ready' then r.ready when 'not_ready' then not r.ready else true end
    order by r.ordered_at, r.order_id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  ),
  lines as materialized (
    select a.order_id,
      jsonb_agg(jsonb_build_object(
        'sku', a.sku, 'product', a.product, 'variant', a.variant, 'imageUrl', a.image_url,
        'quantity', a.quantity, 'short', a.quantity - a.from_rak,
        'stage', wms_private.line_stage(a.from_finishing, a.from_sewing, a.from_cut, a.to_cut)
      ) order by a.sku) as items,
      sum(a.quantity - a.from_rak)::integer as short_quantity
    from wms_private.pipeline_allocation() a
    where a.order_id in (select q.order_id from queue q)
    group by a.order_id
  )
  select o.id, o.external_order_id, o.ordered_at, o.source_status, s.display_name, s.platform,
    l.items, l.short_quantity, wms_private.combined_orders(o.id),
    wms_private.seller_items(o.id, o.work_items), q.ready, o.ship_by,
    wms_private.due_status(o.ship_by, wms_private.order_status_group(s.platform, o.source_status, false), now()),
    wms_private.order_priority_notes(o.id)
  from queue q
  join lines l on l.order_id = q.order_id
  join public.orders o on o.id = q.order_id
  join public.marketplace_stores s on s.id = o.store_id
  order by o.ordered_at, o.id;
$$;

create or replace function public.pack_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_platform public.marketplace_platform;
  v_status text;
  v_items jsonb;
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  select s.platform, o.source_status, o.work_items
    into v_platform, v_status, v_items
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

  if exists (
    select 1 from wms_private.seller_lines(v_items) l
    left join public.order_seller_receipts r on r.order_id = p_order_id and r.item_key = l.item_key
    where coalesce(r.quantity, 0) < l.quantity
  ) then
    raise check_violation using message = 'Seller goods are not received';
  end if;

  for v_line in select l.sku, l.quantity from wms_private.warehouse_lines(v_items) l order by l.sku loop
    insert into public.stock_levels (sku) values (v_line.sku) on conflict do nothing;
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
    -- Giliran stok, termasuk pesanan yang didahulukan, dihitung di satu tempat.
    if coalesce((
      select a.from_rak from wms_private.pipeline_allocation() a where a.order_id = p_order_id and a.sku = v_line.sku
    ), 0) < v_line.quantity then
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

revoke all on function
  wms_private.stock_segments(), wms_private.priority_plan(uuid), wms_private.priority_blocker(uuid),
  wms_private.move_stock_slot(uuid, text, uuid, uuid, integer, boolean), wms_private.release_priority(uuid, uuid),
  wms_private.release_priority_on_status(), wms_private.order_priority_notes(uuid),
  public.get_priority_preview(uuid), public.prioritize_order(uuid, text), public.cancel_order_priority(uuid),
  public.get_order_priorities(uuid), public.get_seller_priority_notes(), public.get_packing_queue(integer, text)
  from public, anon, authenticated;
grant execute on function
  public.get_priority_preview(uuid), public.prioritize_order(uuid, text), public.cancel_order_priority(uuid),
  public.get_order_priorities(uuid), public.get_seller_priority_notes(), public.get_packing_queue(integer, text)
  to authenticated;

commit;
