-- WMS-034: pesanan satu paket yang sama-sama belum lengkap dapat didahulukan sekaligus setelah dikonfirmasi admin (ADR-028).
-- Satu paket hanya berarti ID paket yang sama dari marketplace, bukan pembeli atau alamat yang sama.
begin;

-- Pesanan yang didahulukan bersama memakai group_id yang sama agar dibatalkan bersama.
alter table public.order_priorities add column group_id uuid not null default gen_random_uuid();
create index order_priorities_group_id_idx on public.order_priorities (group_id);

-- Pesanan ini dan pesanan lain di paket yang sama yang barangnya belum lengkap.
create function wms_private.priority_orders(p_order_id uuid)
returns table (order_id uuid)
language sql stable security definer set search_path = '' as $$
  select p_order_id
  union
  select r.order_id
  from jsonb_array_elements(wms_private.combined_orders(p_order_id)) as c(other)
  join wms_private.packing_readiness() r on r.order_id = (c.other->>'id')::uuid and not r.goods_ready;
$$;

drop function wms_private.priority_plan(uuid);
-- Stok hanya diambil dari pesanan di luar paket yang belum lengkap. Batas kirim paling longgar diambil lebih dulu.
create function wms_private.priority_plan(p_order_id uuid)
returns table (
  for_order_id uuid, sku text, product text, to_slot uuid, from_order_id uuid, from_slot uuid, quantity integer
)
language sql stable security definer set search_path = '' as $$
  with segments as materialized (
    select * from wms_private.stock_segments()
  ),
  members as materialized (
    select m.order_id from wms_private.priority_orders(p_order_id) m
  ),
  package as materialized (
    select p_order_id as order_id
    union
    select (c.other->>'id')::uuid from jsonb_array_elements(wms_private.combined_orders(p_order_id)) as c(other)
  ),
  needs as (
    select s.order_id, s.sku, s.product, s.slot_order_id, s.quantity - s.from_rak as units,
      sum(s.quantity - s.from_rak) over (
        partition by s.sku order by s.ordered_at, s.order_id, s.slot_order_id
        rows between unbounded preceding and current row
      ) as through
    from segments s
    where s.order_id in (select m.order_id from members m) and s.quantity > s.from_rak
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
    where s.from_rak > 0 and s.order_id not in (select k.order_id from package k)
  )
  select n.order_id, n.sku, n.product, n.slot_order_id, d.order_id, d.slot_order_id,
    (least(n.through, d.through) - greatest(n.through - n.units, d.through - d.units))::integer
  from needs n
  join donors d on d.sku = n.sku
    and least(n.through, d.through) > greatest(n.through - n.units, d.through - d.units);
$$;

-- null = pesanan dapat didahulukan. combined = pesanan lain di paket yang sama menunggu barang seller.
create or replace function wms_private.priority_blocker(p_order_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  with waiting_seller as (
    select m.order_id
    from wms_private.priority_orders(p_order_id) m
    join public.orders o on o.id = m.order_id
    where exists (
      select 1 from jsonb_array_elements(wms_private.seller_items(o.id, o.work_items)) as i(item)
      where i.item->>'receivedAt' is null
    )
  )
  select case
    when r.order_id is null then 'not_waiting'
    when r.goods_ready then 'ready'
    when exists (select 1 from waiting_seller w where w.order_id = p_order_id) then 'seller_goods'
    when exists (select 1 from waiting_seller) then 'combined'
    when (
      select sum(a.quantity - a.from_rak) from wms_private.pipeline_allocation() a
      where a.order_id in (select m.order_id from wms_private.priority_orders(p_order_id) m)
    ) > (select coalesce(sum(p.quantity), 0) from wms_private.priority_plan(p_order_id) p) then 'no_stock'
  end
  from (select 1) as one
  left join wms_private.packing_readiness() r on r.order_id = p_order_id;
$$;

create or replace function public.get_priority_preview(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with plan as materialized (
    select * from wms_private.priority_plan(p_order_id)
  )
  select jsonb_build_object(
    'blocker', wms_private.priority_blocker(p_order_id),
    'packageOrders', coalesce((
      select jsonb_agg(o.external_order_id order by o.ordered_at, o.id)
      from wms_private.priority_orders(p_order_id) m
      join public.orders o on o.id = m.order_id
      where o.id <> p_order_id
    ), '[]'::jsonb),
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
          from plan p group by p.from_order_id, p.sku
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

drop function public.prioritize_order(uuid, text);
-- p_with_package = admin memastikan pesanan lain di paket yang sama bukan pesanan ganda.
create function public.prioritize_order(p_order_id uuid, p_reason text, p_with_package boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_blocker text;
  v_group uuid := gen_random_uuid();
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
  -- Packing dan mutasi stok SKU di paket ini menunggu sampai giliran selesai ditukar.
  perform 1 from public.stock_levels l
    where l.sku in (
      select a.sku from wms_private.pipeline_allocation() a
      where a.order_id in (select m.order_id from wms_private.priority_orders(p_order_id) m)
    )
    order by l.sku for update;

  v_blocker := wms_private.priority_blocker(p_order_id);
  if v_blocker is not null then
    raise check_violation using message = 'Priority blocked: ' || v_blocker;
  end if;
  if not coalesce(p_with_package, false)
    and exists (select 1 from wms_private.priority_orders(p_order_id) m where m.order_id <> p_order_id) then
    raise check_violation using message = 'Package confirmation is required';
  end if;

  select jsonb_agg(to_jsonb(p)) into v_plan from wms_private.priority_plan(p_order_id) p;
  insert into public.order_priorities (order_id, reason, created_by, group_id)
    select distinct m.for_order_id, v_reason, (select auth.uid()), v_group
    from jsonb_to_recordset(v_plan) as m(for_order_id uuid);
  insert into public.order_priority_sources (priority_id, from_order_id, sku, quantity)
    select p.id, m.from_order_id, m.sku, sum(m.quantity)
    from jsonb_to_recordset(v_plan) as m(for_order_id uuid, sku text, from_order_id uuid, quantity integer)
    join public.order_priorities p on p.group_id = v_group and p.order_id = m.for_order_id
    group by p.id, m.from_order_id, m.sku;
  for v_move in
    select * from jsonb_to_recordset(v_plan)
      as m(for_order_id uuid, sku text, to_slot uuid, from_order_id uuid, from_slot uuid, quantity integer)
  loop
    perform wms_private.move_stock_slot(v_move.for_order_id, v_move.sku, v_move.to_slot, v_move.from_slot, v_move.quantity, true);
    perform wms_private.move_stock_slot(v_move.from_order_id, v_move.sku, v_move.from_slot, v_move.to_slot, v_move.quantity, false);
  end loop;

  if not exists (select 1 from wms_private.packing_readiness() r where r.order_id = p_order_id and r.ready) then
    raise check_violation using message = 'Priority blocked: no_stock';
  end if;
end;
$$;

-- Pesanan satu paket yang didahulukan bersama ikut dibatalkan, kecuali yang sudah dipacking.
create or replace function public.cancel_order_priority(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_orders uuid[];
  v_id uuid;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  select array_agg(distinct x.order_id) into v_orders
  from public.order_priorities p
  join public.order_priorities x on x.group_id = p.group_id and x.cancelled_at is null
  where p.order_id = p_order_id and p.cancelled_at is null;
  perform 1 from public.orders where id = p_order_id or id = any (v_orders) order by id for update;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise unique_violation using message = 'Order is already packed';
  end if;
  if not exists (select 1 from public.order_priorities where order_id = p_order_id and cancelled_at is null) then
    raise no_data_found using message = 'Priority was not found';
  end if;
  for v_id in
    select o.id from unnest(v_orders) as o(id)
    where not exists (select 1 from public.order_packings k where k.order_id = o.id)
    order by o.id
  loop
    perform wms_private.release_priority(v_id, (select auth.uid()));
  end loop;
end;
$$;

-- packageOrders = pesanan satu paket yang didahulukan bersama dan masih berlaku.
create or replace function wms_private.order_priority_notes(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'direction', n.direction, 'reason', p.reason, 'byName', u.display_name,
    'createdAt', p.created_at, 'cancelledAt', p.cancelled_at, 'orders', n.orders,
    'packageOrders', case when n.direction = 'taken' then coalesce((
      select jsonb_agg(o.external_order_id order by o.ordered_at, o.id)
      from public.order_priorities x join public.orders o on o.id = x.order_id
      where x.group_id = p.group_id and x.id <> p.id and x.cancelled_at is null
    ), '[]'::jsonb) else '[]'::jsonb end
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

revoke all on function wms_private.priority_orders(uuid), wms_private.priority_plan(uuid)
  from public, anon, authenticated;
revoke all on function public.prioritize_order(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.prioritize_order(uuid, text, boolean) to authenticated;

commit;
