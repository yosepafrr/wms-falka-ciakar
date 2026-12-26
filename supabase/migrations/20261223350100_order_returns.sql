-- WMS-042: terima barang retur dan paket gagal kirim yang sampai kembali di gudang.
begin;

create table public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  reason text not null check (reason in ('customer_return', 'failed_delivery')),
  received_by uuid not null references public.profiles (id),
  received_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  check ((cancelled_by is null) = (cancelled_at is null))
);
create index order_returns_order_idx on public.order_returns (order_id);
create index order_returns_received_idx on public.order_returns (received_at desc, id);

-- good masuk rak, repair masuk finishing, damaged hanya dicatat. Barang seller tidak pernah menambah stok.
create table public.order_return_items (
  return_id uuid not null references public.order_returns (id) on delete cascade,
  item_key text not null,
  by_seller boolean not null,
  sku text,
  product text not null,
  good integer not null check (good >= 0),
  repair integer not null check (repair >= 0),
  damaged integer not null check (damaged >= 0),
  note text check (char_length(note) between 3 and 200),
  primary key (return_id, item_key),
  check (good + repair + damaged > 0),
  check (repair + damaged = 0 or note is not null),
  check (not by_seller or repair = 0)
);

alter table public.order_returns enable row level security;
alter table public.order_return_items enable row level security;
revoke all on public.order_returns, public.order_return_items from public, anon, authenticated;

alter table public.stock_movements
  drop constraint stock_movements_order_kind_check,
  add constraint stock_movements_order_kind_check check ((kind in ('pack', 'unpack', 'return')) = (order_id is not null));

-- Isi pesanan yang bisa kembali. Pesanan yang dipacking di WMS memakai barang yang benar-benar keluar dari rak.
create function wms_private.returnable_lines(p_order_id uuid)
returns table (item_key text, by_seller boolean, sku text, product text, variant text, image_url text, quantity integer, returned integer)
language sql stable security definer set search_path = '' as $$
  with target as (
    select o.id, o.work_items, exists (select 1 from public.order_packings k where k.order_id = o.id) as packed
    from public.orders o where o.id = p_order_id
  ),
  shipped as (
    select v.sku, (-sum(v.quantity_delta))::integer as quantity
    from public.stock_movements v
    where v.order_id = p_order_id and v.kind in ('pack', 'unpack')
    group by v.sku having sum(v.quantity_delta) < 0
  ),
  lines as (
    select 'sku:' || g.sku as item_key, false as by_seller, g.sku, g.product, g.variant, g.image_url, g.quantity
    from target t cross join lateral wms_private.warehouse_lines(t.work_items) g
    where not t.packed
    union all
    select 'sku:' || s.sku, false, s.sku, m.display_name, g.variant, coalesce(m.image_url, g.image_url), s.quantity
    from target t
    join shipped s on t.packed
    join public.master_products m on m.sku = s.sku
    left join lateral (
      select w.variant, w.image_url from wms_private.warehouse_lines(t.work_items) w where w.sku = s.sku
    ) g on true
    union all
    select 'seller:' || l.item_key, true, l.sku, coalesce(l.product, 'Produk tanpa nama'), l.variant, l.image_url, l.quantity
    from target t cross join lateral wms_private.seller_lines(t.work_items) l
    where case when t.packed
      -- Barang yang keluar dari rak tetap barang gudang walau pengaturan produknya berubah.
      then not exists (select 1 from shipped s where s.sku = l.sku)
      else exists (select 1 from wms_private.warehouse_lines(t.work_items)) end
  )
  select l.item_key, l.by_seller, l.sku, l.product, l.variant, l.image_url, l.quantity,
    coalesce((
      select sum(i.good + i.repair + i.damaged)::integer
      from public.order_return_items i join public.order_returns r on r.id = i.return_id
      where r.order_id = p_order_id and r.cancelled_at is null and i.item_key = l.item_key
    ), 0)
  from lines l;
$$;

-- Paket yang belum meninggalkan gudang memakai Batalkan packing, bukan retur.
create function wms_private.has_left_warehouse(p_platform public.marketplace_platform, p_status text, p_packed boolean)
returns boolean language sql immutable set search_path = '' as $$
  select case wms_private.order_status_group(p_platform, p_status, p_packed)
    when 'shipped' then true
    when 'completed' then true
    when 'returned' then true
    when 'failed' then p_packed
    when 'cancelled' then p_packed
    else false
  end;
$$;
create function wms_private.order_left_warehouse(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select wms_private.has_left_warehouse(s.platform, o.source_status,
    exists (select 1 from public.order_packings p where p.order_id = o.id))
  from public.orders o join public.marketplace_stores s on s.id = o.store_id where o.id = p_order_id;
$$;
revoke all on function wms_private.returnable_lines(uuid), wms_private.order_left_warehouse(uuid),
  wms_private.has_left_warehouse(public.marketplace_platform, text, boolean) from public, anon, authenticated;

create function public.find_return_orders(p_code text)
returns table (
  id uuid, external_order_id text, store_id uuid, store_name text, platform public.marketplace_platform,
  source_status text, status_group text, packed boolean, state text, items jsonb
)
language sql stable security definer set search_path = '' as $$
  with codes as (
    select distinct c.code
    from (select btrim(p_code) as raw) r
    cross join lateral (values (r.raw), (upper(r.raw))) as c(code)
    where wms_private.has_warehouse_access() and length(r.raw) between 4 and 100
  ),
  matched as (
    select o.id from public.orders o join codes c on o.external_order_id = c.code
    union
    select o.id from public.orders o join codes c
      on o.packages @> jsonb_build_array(jsonb_build_object('trackingNumber', c.code))
      or o.packages @> jsonb_build_array(jsonb_build_object('id', c.code))
  )
  select o.id, o.external_order_id, s.id, s.display_name, s.platform, o.source_status,
    wms_private.order_status_group(s.platform, o.source_status, k.packed), k.packed,
    case
      when not wms_private.order_left_warehouse(o.id) then 'not_shipped'
      when lines.items is null then 'no_items'
      when lines.left_quantity <= 0 then 'done'
      else 'open'
    end,
    coalesce(lines.items, '[]'::jsonb)
  from matched
  join public.orders o on o.id = matched.id
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (select exists (select 1 from public.order_packings p where p.order_id = o.id) as packed) k
  left join lateral (
    select jsonb_agg(jsonb_build_object(
        'key', l.item_key, 'bySeller', l.by_seller, 'sku', l.sku, 'product', l.product, 'variant', l.variant,
        'imageUrl', l.image_url, 'quantity', l.quantity, 'returned', l.returned
      ) order by l.by_seller, l.product, l.item_key) as items,
      sum(greatest(0, l.quantity - l.returned)) as left_quantity
    from wms_private.returnable_lines(o.id) l
  ) lines on true
  order by o.ordered_at, o.id;
$$;

-- p_items: [{"key", "good", "repair", "damaged", "note"}] untuk barang yang benar-benar sampai.
create function public.record_order_return(p_order_id uuid, p_reason text, p_items jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  if p_reason is null or p_reason not in ('customer_return', 'failed_delivery') then
    raise check_violation using message = 'Return reason is not valid';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 100
    or exists (
      select 1 from jsonb_array_elements(p_items) as e(entry)
      where jsonb_typeof(entry) <> 'object' or entry->>'key' is null
        or coalesce(entry->>'good', '') !~ '^[0-9]{1,7}$'
        or coalesce(entry->>'repair', '') !~ '^[0-9]{1,7}$'
        or coalesce(entry->>'damaged', '') !~ '^[0-9]{1,7}$'
    )
    or (select count(*) <> count(distinct entry->>'key') from jsonb_array_elements(p_items) as e(entry)) then
    raise check_violation using message = 'Return items are not valid';
  end if;

  -- Pesanan dikunci agar dua penerimaan tidak melebihi jumlah yang dikirim.
  perform 1 from public.orders o where o.id = p_order_id for update;
  if not found then
    raise no_data_found using message = 'Order was not found';
  end if;
  if not wms_private.order_left_warehouse(p_order_id) then
    raise check_violation using message = 'Order has not left the warehouse';
  end if;

  insert into public.order_returns (order_id, reason, received_by)
  values (p_order_id, p_reason, (select auth.uid())) returning id into v_id;

  for v_line in
    select e.key, e.good, e.repair, e.damaged, e.good + e.repair + e.damaged as total,
      nullif(btrim(e.note), '') as note, l.item_key, l.by_seller, l.sku, l.product, l.quantity - l.returned as remaining
    from jsonb_to_recordset(p_items) as e(key text, good integer, repair integer, damaged integer, note text)
    left join wms_private.returnable_lines(p_order_id) l on l.item_key = e.key
    order by l.sku, e.key
  loop
    if v_line.item_key is null then
      raise no_data_found using message = 'Return item was not found';
    end if;
    if v_line.total < 1 or v_line.total > v_line.remaining then
      raise check_violation using message = 'Return quantity is out of range';
    end if;
    if v_line.by_seller and v_line.repair > 0 then
      raise check_violation using message = 'Seller goods are not repaired here';
    end if;
    if v_line.repair + v_line.damaged > 0 and (v_line.note is null or char_length(v_line.note) not between 3 and 200) then
      raise check_violation using message = 'Return note is required';
    end if;

    insert into public.order_return_items (return_id, item_key, by_seller, sku, product, good, repair, damaged, note)
    values (v_id, v_line.item_key, v_line.by_seller, v_line.sku, v_line.product,
      v_line.good, v_line.repair, v_line.damaged,
      case when v_line.repair + v_line.damaged > 0 then v_line.note end);
    continue when v_line.by_seller;

    if v_line.repair > 0 then
      -- Kunci yang sama dengan record_production.
      perform pg_advisory_xact_lock(hashtextextended('wms.production:' || v_line.sku, 0));
      insert into public.sewer_levels as l (sku, stage, sewer_id, quantity, rework, rework_note)
      values (v_line.sku, 'finishing', null, v_line.repair, v_line.repair, v_line.note)
      on conflict (sku, stage, sewer_id) do update set quantity = l.quantity + excluded.quantity,
        rework = l.rework + excluded.rework, rework_note = excluded.rework_note;
      insert into public.production_levels as p (sku, stage, quantity) values (v_line.sku, 'finishing', v_line.repair)
      on conflict (sku, stage) do update set quantity = p.quantity + excluded.quantity, updated_at = now();
      insert into public.production_movements (sku, from_stage, to_stage, quantity, recorded_by, note)
      values (v_line.sku, null, 'finishing', v_line.repair, (select auth.uid()), 'Retur: ' || v_line.note);
    end if;
    if v_line.good > 0 then
      insert into public.stock_levels (sku) values (v_line.sku) on conflict do nothing;
      select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
      insert into public.stock_movements (sku, kind, quantity_delta, balance_after, recorded_by, order_id)
      values (v_line.sku, 'return', v_line.good, v_on_hand + v_line.good, (select auth.uid()), p_order_id);
      update public.stock_levels l set on_hand = v_on_hand + v_line.good, updated_at = now() where l.sku = v_line.sku;
    end if;
  end loop;
  return v_id;
end;
$$;

-- Salah catat: stok ditarik lagi selama barangnya belum dipakai. Riwayatnya tetap tersimpan.
create function public.cancel_order_return(p_return_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  select r.order_id into v_order_id from public.order_returns r where r.id = p_return_id;
  if not found then
    raise no_data_found using message = 'Return was not found';
  end if;
  perform 1 from public.orders where id = v_order_id for update;
  update public.order_returns set cancelled_at = now(), cancelled_by = (select auth.uid())
  where id = p_return_id and cancelled_at is null;
  if not found then
    raise check_violation using message = 'Return is already cancelled';
  end if;

  for v_line in
    select i.sku, i.good, i.repair from public.order_return_items i
    where i.return_id = p_return_id and not i.by_seller order by i.sku
  loop
    if v_line.repair > 0 then
      perform pg_advisory_xact_lock(hashtextextended('wms.production:' || v_line.sku, 0));
      -- rework ikut turun saat barang retur diloloskan atau dikirim ke penjahit.
      update public.sewer_levels l set quantity = l.quantity - v_line.repair, rework = l.rework - v_line.repair,
        rework_note = case when l.rework > v_line.repair then l.rework_note end
      where l.sku = v_line.sku and l.stage = 'finishing' and l.sewer_id is null and l.rework >= v_line.repair;
      if not found then
        raise check_violation using message = 'Returned goods are already used';
      end if;
      update public.production_levels p set quantity = p.quantity - v_line.repair, updated_at = now()
      where p.sku = v_line.sku and p.stage = 'finishing';
    end if;
    if v_line.good > 0 then
      select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v_line.sku for update;
      if v_on_hand < v_line.good then
        raise check_violation using message = 'Returned goods are already used';
      end if;
      insert into public.stock_movements (sku, kind, quantity_delta, balance_after, note, recorded_by, order_id)
      values (v_line.sku, 'return', -v_line.good, v_on_hand - v_line.good, 'Penerimaan retur dibatalkan', (select auth.uid()), v_order_id);
      update public.stock_levels l set on_hand = v_on_hand - v_line.good, updated_at = now() where l.sku = v_line.sku;
    end if;
  end loop;
end;
$$;

-- Riwayat terbaru, atau riwayat satu pesanan untuk detailnya. Maksimal 21 baris.
create function public.get_order_returns(p_offset integer default 0, p_order_id uuid default null)
returns table (
  id uuid, order_id uuid, external_order_id text, store_name text, platform public.marketplace_platform,
  reason text, received_at timestamptz, received_by_name text, cancelled_at timestamptz, cancelled_by_name text, items jsonb
)
language sql stable security definer set search_path = '' as $$
  select r.id, o.id, o.external_order_id, s.display_name, s.platform, r.reason, r.received_at, p.display_name,
    r.cancelled_at, c.display_name,
    (select jsonb_agg(jsonb_build_object(
        'key', i.item_key, 'bySeller', i.by_seller, 'sku', i.sku, 'product', i.product,
        'good', i.good, 'repair', i.repair, 'damaged', i.damaged, 'note', i.note
      ) order by i.by_seller, i.product, i.item_key)
      from public.order_return_items i where i.return_id = r.id)
  from public.order_returns r
  join public.orders o on o.id = r.order_id
  join public.marketplace_stores s on s.id = o.store_id
  left join public.profiles p on p.id = r.received_by
  left join public.profiles c on c.id = r.cancelled_by
  where wms_private.has_warehouse_access() and (p_order_id is null or r.order_id = p_order_id)
  order by r.received_at desc, r.id
  limit 21 offset greatest(0, coalesce(p_offset, 0));
$$;

-- Pesanan yang barangnya sudah diterima kembali tidak boleh menambah stok sekali lagi lewat Batalkan packing.
create or replace function public.unpack_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_line record;
  v_on_hand integer;
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  if exists (select 1 from public.order_returns where order_id = p_order_id and cancelled_at is null) then
    raise check_violation using message = 'Order already has returned goods';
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

revoke all on function public.find_return_orders(text), public.record_order_return(uuid, text, jsonb),
  public.cancel_order_return(uuid), public.get_order_returns(integer, uuid) from public, anon, authenticated;
grant execute on function public.find_return_orders(text), public.record_order_return(uuid, text, jsonb),
  public.cancel_order_return(uuid), public.get_order_returns(integer, uuid) to authenticated;

commit;
