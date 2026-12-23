-- WMS-009: koreksi SKU dan jumlah oleh Owner. Hanya berlaku di WMS dan bertahan saat pesanan disinkronkan ulang (ADR-016).
begin;

-- Riwayat koreksi. Baris terakhir per line_key adalah yang berlaku. sku kosong = dikembalikan ke data marketplace.
create table public.order_item_corrections (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id),
  line_key text not null,
  original_sku text,
  original_quantity integer not null,
  sku text references public.master_products (sku),
  quantity integer check (quantity between 1 and 9999),
  reason text not null check (char_length(reason) between 1 and 500),
  corrected_by uuid not null references public.profiles (id),
  corrected_at timestamptz not null default now(),
  check ((sku is null) = (quantity is null))
);

create index order_item_corrections_order_idx on public.order_item_corrections (order_id, line_key, id desc);
alter table public.order_item_corrections enable row level security;
revoke all on public.order_item_corrections from public, anon, authenticated;

-- Identitas baris: produk, varian, SKU asli, dan urutan kemunculannya. Tetap sama walau urutan baris berubah.
create function wms_private.keyed_items(p_items jsonb)
returns table (item jsonb, line_number bigint, line_key text)
language sql immutable set search_path = '' as $$
  select l.item, l.line_number,
    md5(jsonb_build_array(l.item->>'productId', l.item->>'variantId', btrim(l.item->>'sku'), l.item->>'variant')::text)
      || ':' || row_number() over (
        partition by l.item->>'productId', l.item->>'variantId', btrim(l.item->>'sku'), l.item->>'variant'
        order by l.line_number
      )
  from jsonb_array_elements(p_items) with ordinality as l(item, line_number);
$$;

create function wms_private.apply_item_corrections(p_order_id uuid, p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  with latest as (
    select distinct on (c.line_key) c.line_key, c.sku, c.quantity
    from public.order_item_corrections c
    where c.order_id = p_order_id
    order by c.line_key, c.id desc
  )
  select coalesce(jsonb_agg(
    k.item || jsonb_build_object('lineKey', k.line_key)
    || case when c.sku is null then '{}'::jsonb else jsonb_build_object(
        'corrected', true, 'sku', c.sku, 'quantity', c.quantity,
        'originalSku', k.item->>'sku', 'originalQuantity', k.item->'quantity'
      ) end
    -- Nama, varian, dan foto marketplace tidak lagi menggambarkan barang setelah SKU diganti.
    || case when c.sku is null or c.sku = btrim(coalesce(k.item->>'sku', '')) then '{}'::jsonb else jsonb_build_object(
        'product', m.display_name, 'variant', null, 'imageUrl', m.image_url,
        'originalProduct', k.item->>'product', 'originalVariant', k.item->>'variant'
      ) end
    order by k.line_number
  ), '[]'::jsonb)
  from wms_private.keyed_items(p_items) k
  left join latest c on c.line_key = k.line_key
  left join public.master_products m on m.sku = c.sku;
$$;

-- items = data asli marketplace. work_items = barang yang dikerjakan gudang setelah koreksi.
alter table public.orders add column work_items jsonb;
update public.orders set work_items = wms_private.apply_item_corrections(id, items);
alter table public.orders alter column work_items set not null;

create function wms_private.set_order_work_items()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.work_items := wms_private.apply_item_corrections(new.id, new.items);
  return new;
end;
$$;

create trigger set_order_work_items
  before insert or update of items on public.orders
  for each row execute function wms_private.set_order_work_items();

create or replace function wms_private.reserved_lines()
returns table (
  order_id uuid, ordered_at timestamptz, sku text, quantity integer,
  product text, variant text, image_url text
)
language sql stable security definer set search_path = '' as $$
  select o.id, o.ordered_at, l.sku, l.quantity, l.product, l.variant, l.image_url
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral wms_private.warehouse_lines(o.work_items) l
  where wms_private.is_awaiting_packing(s.platform, o.source_status)
    and not exists (select 1 from public.order_packings p where p.order_id = o.id);
$$;

create or replace function public.pack_order(p_order_id uuid)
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

  select s.platform, o.source_status, o.work_items, o.ordered_at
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

-- p_sku dan p_quantity kosong = kembalikan baris ke data marketplace.
create function public.correct_order_item(
  p_order_id uuid, p_line_key text, p_reason text,
  p_sku text default null, p_quantity integer default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
  v_group text;
  v_line jsonb;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Order correction access is required';
  end if;
  if v_reason is null or char_length(v_reason) > 500 then
    raise check_violation using message = 'Correction reason is required';
  end if;
  if (p_sku is null) <> (p_quantity is null) or p_quantity not between 1 and 9999 then
    raise check_violation using message = 'Correction quantity is out of range';
  end if;

  select o.items, wms_private.order_status_group(s.platform, o.source_status, false)
    into v_items, v_group
  from public.orders o join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id for update of o;
  if not found then
    raise no_data_found using message = 'Order was not found';
  end if;
  if exists (select 1 from public.order_packings where order_id = p_order_id) then
    raise check_violation using message = 'Order is already packed';
  end if;
  if v_group not in ('unpaid', 'ready', 'arranged', 'failed') then
    raise check_violation using message = 'Order can no longer be corrected';
  end if;
  select k.item into v_line from wms_private.keyed_items(v_items) k where k.line_key = p_line_key;
  if v_line is null then
    raise no_data_found using message = 'Order line was not found';
  end if;
  if p_sku is not null and not exists (select 1 from public.master_products where sku = p_sku) then
    raise no_data_found using message = 'Correction product was not found';
  end if;

  insert into public.order_item_corrections (
    order_id, line_key, original_sku, original_quantity, sku, quantity, reason, corrected_by
  ) values (
    p_order_id, p_line_key, v_line->>'sku', (v_line->>'quantity')::integer, p_sku, p_quantity, v_reason, (select auth.uid())
  );
  update public.orders set work_items = wms_private.apply_item_corrections(id, items) where id = p_order_id;
end;
$$;

revoke all on function
  wms_private.keyed_items(jsonb),
  wms_private.apply_item_corrections(uuid, jsonb),
  wms_private.set_order_work_items(),
  public.correct_order_item(uuid, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.correct_order_item(uuid, text, text, text, integer) to authenticated;

-- Portal seller memakai barang setelah koreksi dan label status bahasa Indonesia (WMS-017).
drop function public.get_seller_orders(text, integer);
create function public.get_seller_orders(p_view text default 'waiting', p_offset integer default 0)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text,
  store_name text, platform public.marketplace_platform, items jsonb,
  packing_status text, packed_at timestamptz, production_stage text, status_group text
)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select o.*, s.display_name as store_name, s.platform, k.packed_at,
      wms_private.order_status_group(s.platform, o.source_status, k.order_id is not null) as status_group,
      case
        when k.order_id is not null then 'packed'
        when not exists (select 1 from wms_private.warehouse_lines(o.work_items)) then 'not_warehouse'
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
    m.work_items, m.packing_status, m.packed_at, st.stage, m.status_group
  from mine m
  left join stages st on st.order_id = m.id
  where coalesce(p_view, 'all') not in ('waiting', 'packed') or m.packing_status = p_view
  order by
    case when p_view = 'packed' then m.packed_at end desc nulls last,
    case when p_view = 'waiting' then m.ordered_at end asc,
    m.ordered_at desc, m.id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.get_seller_summary()
returns table (waiting_orders integer, packed_orders integer, store_count integer)
language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (
      where k.order_id is null
        and wms_private.is_awaiting_packing(s.platform, o.source_status)
        and exists (select 1 from wms_private.warehouse_lines(o.work_items))
    )::integer,
    count(*) filter (where k.order_id is not null and wms_private.is_awaiting_packing(s.platform, o.source_status))::integer,
    (select count(*)::integer from public.store_sellers where seller_id = (select auth.uid()))
  from public.store_sellers ss
  join public.marketplace_stores s on s.id = ss.store_id
  left join public.orders o on o.store_id = s.id
  left join public.order_packings k on k.order_id = o.id
  where wms_private.is_seller() and ss.seller_id = (select auth.uid());
$$;

revoke all on function public.get_seller_orders(text, integer) from public, anon, authenticated;
grant execute on function public.get_seller_orders(text, integer) to authenticated;

commit;
