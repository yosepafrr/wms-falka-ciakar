-- Hanca manual: potongan yang belum sempat dicatat langsung diserahkan ke penjahit (ADR-034).
begin;

-- Pada catatan potong: hanca manual yang membuatnya.
alter table public.production_movements add column handover_id uuid references public.production_movements (id);
create index production_movements_handover_idx on public.production_movements (handover_id) where handover_id is not null;

-- Mencatat potong dan serah sekaligus. Kebutuhan pesanan tertutup dulu, lalu antrian potong manual yang terlama.
create function public.add_manual_handover(p_sku text, p_worker_id uuid, p_quantity integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_sku text;
  v_left integer := p_quantity;
  v_part integer;
  v_request record;
  v_cuts uuid[] := '{}';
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
  perform pg_advisory_xact_lock(hashtextextended('wms.production:' || v_sku, 0));

  select least(v_left, coalesce(sum(a.to_cut), 0)::integer) into v_part
  from wms_private.pipeline_allocation() a where a.sku = v_sku;
  if v_part > 0 then
    v_cuts := v_cuts || public.record_production(v_sku, 'cut', v_part);
    v_left := v_left - v_part;
  end if;
  for v_request in
    select r.id, r.remaining from public.cut_requests r
    where r.sku = v_sku and r.cancelled_at is null and r.remaining > 0
    order by r.created_at, r.id
  loop
    exit when v_left = 0;
    v_part := least(v_left, v_request.remaining);
    v_cuts := v_cuts || public.record_production(v_sku, 'cut', v_part, p_cut_request_id => v_request.id);
    v_left := v_left - v_part;
  end loop;
  if v_left > 0 then
    v_cuts := v_cuts || public.record_production(v_sku, 'cut', v_left);
  end if;

  v_id := public.record_production(v_sku, 'start_sewing', p_quantity, p_worker_id);
  update public.production_movements m set handover_id = v_id where m.id = any (v_cuts);
  return v_id;
end;
$$;

create or replace function public.cancel_production(p_movement_id uuid)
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
  -- Potongan dari hanca manual hanya batal bersama hancanya.
  if exists (select 1 from public.production_movements h where h.id = v.handover_id and h.cancelled_at is null) then
    raise check_violation using message = 'Goods are already used';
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

  -- Hanca manual tidak pernah ada di antrian jahit, jadi potongannya ikut dibatalkan.
  for v_line in select m.id from public.production_movements m where m.handover_id = p_movement_id and m.cancelled_at is null loop
    perform public.cancel_production(v_line.id);
  end loop;
end;
$$;

-- Potongan dari hanca manual tidak tampil sendiri; pembatalannya lewat catatan hancanya.
drop function public.get_production_history(text);
create function public.get_production_history(p_into text)
returns table (
  id uuid, sku text, from_stage public.production_stage, quantity integer, worker_name text,
  recorded_at timestamptz, recorded_by_name text, manual_handover boolean
)
language sql stable security definer set search_path = '' as $$
  select v.id, v.sku, v.from_stage, v.quantity, t.name, v.recorded_at, p.display_name,
    exists (select 1 from public.production_movements c where c.handover_id = v.id)
  from public.production_movements v
  left join public.team_members t on t.id = v.worker_id
  left join public.profiles p on p.id = v.recorded_by
  where v.cancelled_at is null and v.handover_id is null
    and coalesce(v.to_stage::text, 'rack') = p_into
    and (v.from_stage is not null or v.to_stage = 'cut')
    and case when v.from_stage = 'finishing' then wms_private.can_manage_finishing() else wms_private.can_manage_sewing() end
  order by v.recorded_at desc, v.id
  limit 20;
$$;

revoke all on function public.add_manual_handover(text, uuid, integer), public.get_production_history(text)
  from public, anon, authenticated;
grant execute on function public.add_manual_handover(text, uuid, integer), public.get_production_history(text)
  to authenticated;

commit;
