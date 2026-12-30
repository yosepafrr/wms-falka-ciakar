-- Potong manual untuk stok, pembatalan tiap tahap produksi, dan potong tanpa pilihan tukang (ADR-034).
begin;

-- Antrian potong yang ditambahkan sendiri, di luar kebutuhan pesanan.
create table public.cut_requests (
  id uuid primary key default gen_random_uuid(),
  sku text not null references public.master_products (sku) on update cascade,
  quantity integer not null check (quantity between 1 and 100000),
  remaining integer not null check (remaining >= 0 and remaining <= quantity),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id)
);
create index cut_requests_open_idx on public.cut_requests (created_at) where remaining > 0 and cancelled_at is null;
alter table public.cut_requests enable row level security;
revoke all on public.cut_requests from public, anon, authenticated;

alter table public.production_movements
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references public.profiles (id),
  add column cut_request_id uuid references public.cut_requests (id),
  add column request_used integer not null default 0,
  -- Catatan perbaikan yang ikut selesai, agar kembali saat dibatalkan.
  add column rework_cleared integer not null default 0,
  add column rework_cleared_note text,
  -- Tanda cetak yang terpakai oleh catatan ini.
  add column settled jsonb not null default '[]';
create index production_movements_recent_idx on public.production_movements (recorded_at desc) where cancelled_at is null;

-- Pembatalan hasil finishing mengurangi rak dengan jenis catatan yang sama.
alter table public.stock_movements drop constraint stock_movements_finish_check;

-- Bagian yang mengisi antrian manual tidak menghabiskan tanda cetak milik pesanan.
create or replace function wms_private.settle_printed_cuts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_left integer := new.quantity - new.request_used;
  v_line record;
  v_used integer;
  v_settled jsonb := '[]';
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
    v_settled := v_settled || jsonb_build_object('sheet', v_line.sheet_id, 'quantity', v_used);
    v_left := v_left - v_used;
  end loop;
  update public.production_movements m set settled = v_settled where m.id = new.id;
  return null;
end;
$$;

drop function public.record_production(text, text, integer, uuid, text);
create function public.record_production(
  p_sku text, p_action text, p_quantity integer, p_worker_id uuid default null, p_note text default null,
  p_cut_request_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_from public.production_stage;
  v_to public.production_stage;
  v_worker uuid := p_worker_id;
  v_have integer;
  v_on_hand integer;
  v_note text := nullif(btrim(p_note), '');
  v_rework integer := 0;
  v_rework_note text;
  v_used integer := 0;
  v_id uuid;
begin
  if not (case when p_action in ('finish', 'rework') then wms_private.can_manage_finishing() else wms_private.can_manage_sewing() end) then
    raise insufficient_privilege using message = 'Production access is required';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    raise check_violation using message = 'Production quantity is out of range';
  end if;
  case p_action
    -- Tukang potong bekerja bersama, jadi hasil potong tidak dicatat per orang.
    when 'cut' then v_from := null; v_to := 'cut'; v_worker := null;
    when 'start_sewing' then v_from := 'cut'; v_to := 'sewing';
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
  if p_action = 'start_sewing' then
    perform 1 from public.team_members t where t.id = p_worker_id and t.job = 'sewer' and t.active for share;
    if not found then
      raise check_violation using message = 'Active team member is required';
    end if;
  end if;
  -- Setor dan perbaikan bergerak berlawanan arah, jadi satu SKU diproses bergiliran.
  perform pg_advisory_xact_lock(hashtextextended('wms.production:' || p_sku, 0));

  if p_cut_request_id is not null then
    -- Potongan otomatis menutup pesanan lebih dulu (ADR-013). Hanya kelebihannya yang mengisi antrian manual.
    select least(r.remaining, greatest(0, p_quantity - coalesce((
      select sum(a.to_cut)::integer from wms_private.pipeline_allocation() a where a.sku = p_sku
    ), 0))) into v_used from public.cut_requests r
    where r.id = p_cut_request_id and r.sku = p_sku and r.cancelled_at is null and r.remaining > 0 and p_action = 'cut'
    for update;
    if not found then
      raise check_violation using message = 'Cut request is no longer open';
    end if;
    update public.cut_requests r set remaining = r.remaining - v_used where r.id = p_cut_request_id;
  end if;

  if v_from in ('sewing', 'finishing') then
    select least(l.rework, p_quantity), l.rework_note into v_rework, v_rework_note from public.sewer_levels l
    where l.sku = p_sku and l.stage = v_from and l.sewer_id is not distinct from p_worker_id and l.quantity >= p_quantity
    for update;
    if not found then
      raise check_violation using message = 'Production stage does not have enough quantity';
    end if;
    update public.sewer_levels l set quantity = l.quantity - p_quantity, rework = l.rework - v_rework,
      rework_note = case when l.rework > v_rework then l.rework_note end
    where l.sku = p_sku and l.stage = v_from and l.sewer_id is not distinct from p_worker_id;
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

  insert into public.production_movements
    (sku, from_stage, to_stage, quantity, recorded_by, worker_id, note, cut_request_id, request_used, rework_cleared, rework_cleared_note)
  values (p_sku, v_from, v_to, p_quantity, (select auth.uid()), v_worker, v_note, p_cut_request_id, v_used,
    v_rework, case when v_rework > 0 then v_rework_note end)
  returning id into v_id;
  return v_id;
end;
$$;

-- Mengembalikan barang ke tahap sebelumnya selama belum dipakai tahap berikutnya. Riwayatnya tetap tersimpan.
create function public.cancel_production(p_movement_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.production_movements;
  v_on_hand integer;
  v_line record;
begin
  select * into v from public.production_movements m where m.id = p_movement_id;
  if not found then
    raise no_data_found using message = 'Production record was not found';
  end if;
  if not (case when v.from_stage = 'finishing' then wms_private.can_manage_finishing() else wms_private.can_manage_sewing() end) then
    raise insufficient_privilege using message = 'Production access is required';
  end if;
  -- Barang retur masuk finishing tanpa tahap asal; batalkan lewat penerimaan returnya.
  if v.from_stage is null and v.to_stage <> 'cut' then
    raise check_violation using message = 'Production record cannot be cancelled';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wms.production:' || v.sku, 0));
  -- Dibaca ulang setelah terkunci agar satu catatan tidak dibatalkan dua kali.
  select * into v from public.production_movements m where m.id = p_movement_id for update;
  if v.cancelled_at is not null then
    raise check_violation using message = 'Production record is already cancelled';
  end if;

  if v.to_stage in ('sewing', 'finishing') then
    -- Barang perbaikan sudah selesai dijahit, jadi tidak boleh ikut kembali menjadi potongan, dan sebaliknya.
    update public.sewer_levels l set quantity = l.quantity - v.quantity,
      rework = l.rework - case when v.from_stage = 'finishing' then v.quantity else 0 end,
      rework_note = case when l.rework > case when v.from_stage = 'finishing' then v.quantity else 0 end then l.rework_note end
    where l.sku = v.sku and l.stage = v.to_stage and l.sewer_id is not distinct from v.worker_id
      and case when v.from_stage = 'finishing' then l.rework else l.quantity - l.rework end >= v.quantity;
    if not found then
      raise check_violation using message = 'Goods are already used';
    end if;
  end if;
  if v.to_stage is not null then
    update public.production_levels p set quantity = p.quantity - v.quantity, updated_at = now()
    where p.sku = v.sku and p.stage = v.to_stage and p.quantity >= v.quantity;
    if not found then
      raise check_violation using message = 'Goods are already used';
    end if;
  else
    select l.on_hand into v_on_hand from public.stock_levels l where l.sku = v.sku for update;
    if v_on_hand is null or v_on_hand < v.quantity then
      raise check_violation using message = 'Goods are already used';
    end if;
    insert into public.stock_movements (sku, kind, quantity_delta, balance_after, note, recorded_by)
    values (v.sku, 'finish', -v.quantity, v_on_hand - v.quantity, 'Hasil finishing dibatalkan', (select auth.uid()));
    update public.stock_levels l set on_hand = v_on_hand - v.quantity, updated_at = now() where l.sku = v.sku;
  end if;

  if v.from_stage in ('sewing', 'finishing') then
    insert into public.sewer_levels as l (sku, stage, sewer_id, quantity, rework, rework_note)
    values (v.sku, v.from_stage, v.worker_id, v.quantity, v.rework_cleared, v.rework_cleared_note)
    on conflict (sku, stage, sewer_id) do update set quantity = l.quantity + excluded.quantity,
      rework = l.rework + excluded.rework, rework_note = coalesce(excluded.rework_note, l.rework_note);
  end if;
  if v.from_stage is not null then
    insert into public.production_levels as p (sku, stage, quantity) values (v.sku, v.from_stage, v.quantity)
    on conflict (sku, stage) do update set quantity = p.quantity + excluded.quantity, updated_at = now();
  end if;

  if v.cut_request_id is not null then
    update public.cut_requests r set remaining = least(r.quantity, r.remaining + v.request_used) where r.id = v.cut_request_id;
  end if;
  if v.settled <> '[]' then
    perform wms_private.lock_print_sheets();
    for v_line in select * from jsonb_to_recordset(v.settled) as s(sheet bigint, quantity integer) loop
      update public.print_sheet_cuts c set remaining = least(c.quantity, c.remaining + v_line.quantity)
      where c.sheet_id = v_line.sheet and c.sku = v.sku;
    end loop;
  end if;
  update public.production_movements m set cancelled_at = now(), cancelled_by = (select auth.uid()) where m.id = p_movement_id;
end;
$$;

-- Catatan terbaru yang membawa barang ke satu tahap: cut, sewing, finishing, atau rack.
create function public.get_production_history(p_into text)
returns table (
  id uuid, sku text, from_stage public.production_stage, quantity integer, worker_name text,
  recorded_at timestamptz, recorded_by_name text
)
language sql stable security definer set search_path = '' as $$
  select v.id, v.sku, v.from_stage, v.quantity, t.name, v.recorded_at, p.display_name
  from public.production_movements v
  left join public.team_members t on t.id = v.worker_id
  left join public.profiles p on p.id = v.recorded_by
  where v.cancelled_at is null
    and coalesce(v.to_stage::text, 'rack') = p_into
    and (v.from_stage is not null or v.to_stage = 'cut')
    and case when v.from_stage = 'finishing' then wms_private.can_manage_finishing() else wms_private.can_manage_sewing() end
  order by v.recorded_at desc, v.id
  limit 20;
$$;

-- SKU yang boleh dipotong: barang gudang, bukan paket. Maksimal 20 hasil.
create function public.get_cut_options(p_search text)
returns table (sku text)
language sql stable security definer set search_path = '' as $$
  select m.sku from public.master_products m
  where wms_private.can_manage_sewing()
    and m.process_in_warehouse and not m.supplied_by_seller and not wms_private.is_bundle(m.sku)
    and strpos(lower(m.sku), lower(btrim(coalesce(p_search, '')))) > 0
  order by lower(m.sku)
  limit 20;
$$;

create function public.add_cut_request(p_sku text, p_quantity integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_sku text;
  v_id uuid;
begin
  if not wms_private.can_manage_sewing() then
    raise insufficient_privilege using message = 'Production access is required';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    raise check_violation using message = 'Production quantity is out of range';
  end if;
  select m.sku into v_sku from public.master_products m
  where lower(m.sku) = lower(btrim(p_sku))
    and m.process_in_warehouse and not m.supplied_by_seller and not wms_private.is_bundle(m.sku);
  if not found then
    raise no_data_found using message = 'Warehouse product was not found';
  end if;
  insert into public.cut_requests (sku, quantity, remaining, created_by)
  values (v_sku, p_quantity, p_quantity, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.get_cut_requests()
returns table (id uuid, sku text, image_url text, quantity integer, remaining integer, created_at timestamptz, created_by_name text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.sku, m.image_url, r.quantity, r.remaining, r.created_at, p.display_name
  from public.cut_requests r
  join public.master_products m on m.sku = r.sku
  left join public.profiles p on p.id = r.created_by
  where wms_private.can_manage_sewing() and r.cancelled_at is null and r.remaining > 0
  order by r.created_at, r.id;
$$;

-- Membatalkan sisa antrian manual. Yang sudah dipotong tetap tercatat. Yang belum pernah dipotong dihapus
-- agar tidak menahan penghapusan Produk Master.
create function public.cancel_cut_request(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.can_manage_sewing() then
    raise insufficient_privilege using message = 'Production access is required';
  end if;
  delete from public.cut_requests r
  where r.id = p_id and r.cancelled_at is null and r.remaining > 0
    and not exists (select 1 from public.production_movements m where m.cut_request_id = r.id);
  if found then return; end if;
  update public.cut_requests r set cancelled_at = now(), cancelled_by = (select auth.uid())
  where r.id = p_id and r.cancelled_at is null and r.remaining > 0;
  if not found then
    raise check_violation using message = 'Cut request is no longer open';
  end if;
end;
$$;

-- Catatan yang dibatalkan tidak ikut riwayat dan hitungan pemeriksaan.
create or replace function public.get_finishing_history()
returns table (
  id uuid, sku text, display_name text, image_url text, quantity integer, passed boolean,
  sewer_name text, note text, recorded_at timestamptz, recorded_by_name text
)
language sql stable security definer set search_path = '' as $$
  select v.id, v.sku, m.display_name, m.image_url, v.quantity, v.to_stage is null, t.name, v.note, v.recorded_at, p.display_name
  from public.production_movements v
  join public.master_products m on m.sku = v.sku
  left join public.team_members t on t.id = v.worker_id
  left join public.profiles p on p.id = v.recorded_by
  where v.from_stage = 'finishing' and v.cancelled_at is null and wms_private.can_manage_finishing()
  order by v.recorded_at desc, v.id
  limit 50;
$$;

create or replace function public.get_finishing_counts()
returns table (waiting integer, reworking integer, passed_today integer, returned_today integer)
language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(l.quantity), 0)::integer from public.sewer_levels l where l.stage = 'finishing'),
    (select coalesce(sum(l.rework), 0)::integer from public.sewer_levels l where l.stage = 'sewing'),
    coalesce(sum(v.quantity) filter (where v.to_stage is null), 0)::integer,
    coalesce(sum(v.quantity) filter (where v.to_stage = 'sewing'), 0)::integer
  from (select 1) one
  left join public.production_movements v on v.from_stage = 'finishing' and v.cancelled_at is null
    and v.recorded_at >= date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta'
  having wms_private.can_manage_finishing();
$$;

revoke all on function
  public.record_production(text, text, integer, uuid, text, uuid),
  public.cancel_production(uuid),
  public.get_production_history(text),
  public.get_cut_options(text),
  public.add_cut_request(text, integer),
  public.get_cut_requests(),
  public.cancel_cut_request(uuid)
  from public, anon, authenticated;
grant execute on function
  public.record_production(text, text, integer, uuid, text, uuid),
  public.cancel_production(uuid),
  public.get_production_history(text),
  public.get_cut_options(text),
  public.add_cut_request(text, integer),
  public.get_cut_requests(),
  public.cancel_cut_request(uuid)
  to authenticated;

-- Barang pada catatan prioritas ditampilkan dengan SKU.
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
            'sku', a.sku, 'product', a.product, 'quantity', a.quantity - a.from_rak,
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
        jsonb_agg(jsonb_build_object('sku', f.sku, 'product', coalesce(m.display_name, f.sku), 'quantity', f.quantity) order by f.sku) as items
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

commit;
