-- Atur pengiriman dari WMS (ADR-020). Aksi tulis ke toko hanya untuk toko yang diizinkan Owner atau Super Admin.
begin;

-- Riwayat izin per toko. Baris terakhir menentukan izin yang berlaku. Tanpa baris berarti tidak diizinkan.
create table public.store_shipping_permissions (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.marketplace_stores (id),
  enabled boolean not null,
  changed_by uuid not null references public.profiles (id),
  changed_at timestamptz not null default now()
);
create index store_shipping_permissions_store_idx on public.store_shipping_permissions (store_id, id desc);

-- Satu baris per permintaan atur pengiriman ke marketplace.
create table public.shipment_arrangements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.marketplace_stores (id),
  order_id uuid not null references public.orders (id),
  package_id text not null check (char_length(package_id) between 1 and 96),
  choice jsonb not null,
  -- unknown = marketplace tidak menjawab, jadi hasilnya dipastikan dari sinkronisasi pesanan.
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed', 'unknown')),
  detail text check (char_length(detail) <= 300),
  requested_by uuid not null references public.profiles (id),
  requested_at timestamptz not null default now(),
  finished_at timestamptz
);
create index shipment_arrangements_package_idx
  on public.shipment_arrangements (store_id, package_id, requested_at desc);

alter table public.store_shipping_permissions enable row level security;
alter table public.shipment_arrangements enable row level security;
revoke all on public.store_shipping_permissions, public.shipment_arrangements from public, anon, authenticated;

create function wms_private.shipping_enabled(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.enabled from public.store_shipping_permissions p where p.store_id = p_store_id order by p.id desc limit 1
  ), false);
$$;

create function public.get_shipping_stores()
returns table (store_id uuid)
language sql stable security definer set search_path = '' as $$
  select s.id from public.marketplace_stores s
  where wms_private.has_warehouse_access() and wms_private.shipping_enabled(s.id);
$$;

create function public.set_store_shipping(p_store_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Management access is required';
  end if;
  if not exists (select 1 from public.marketplace_stores where id = p_store_id) then
    raise no_data_found using message = 'Marketplace store was not found';
  end if;
  insert into public.store_shipping_permissions (store_id, enabled, changed_by)
    values (p_store_id, p_enabled, (select auth.uid()));
end;
$$;

-- Dipakai Edge Function arrange-shipment. Hanya service_role yang menerima token terenkripsi.
create function public.get_shipment_request(p_order_id uuid, p_package_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.get_label_request(p_order_id, p_package_id) || jsonb_build_object(
    'ready', wms_private.order_status_group(s.platform, o.source_status, false) = 'ready',
    'enabled', wms_private.shipping_enabled(s.id)
  )
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id;
$$;

-- Izin, status, dan permintaan ganda diperiksa ulang di dalam kunci sebelum aksi dikirim ke marketplace.
create function public.begin_shipment(p_order_id uuid, p_package_id text, p_user_id uuid, p_choice jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store_id uuid;
  v_ready boolean;
  v_id uuid;
begin
  select o.store_id, wms_private.order_status_group(s.platform, o.source_status, false) = 'ready'
    into v_store_id, v_ready
    from public.orders o
    join public.marketplace_stores s on s.id = o.store_id
    where o.id = p_order_id and wms_private.has_package(o.packages, p_package_id);
  if not found then return jsonb_build_object('code', 'package_not_found'); end if;
  if not exists (
    select 1 from public.profiles where id = p_user_id and role in ('warehouse_admin', 'owner', 'super_admin')
  ) then return jsonb_build_object('code', 'forbidden'); end if;
  if not wms_private.shipping_enabled(v_store_id) then return jsonb_build_object('code', 'shipping_disabled'); end if;
  if not v_ready then return jsonb_build_object('code', 'not_ready'); end if;

  perform pg_advisory_xact_lock(hashtextextended(v_store_id::text || ':' || p_package_id, 0));
  -- Paket gabungan memakai ID yang sama, jadi satu permintaan berlaku untuk semua pesanan di dalamnya.
  if exists (
    select 1 from public.shipment_arrangements a
    where a.store_id = v_store_id and a.package_id = p_package_id
      and a.status in ('pending', 'succeeded', 'unknown') and a.requested_at > now() - interval '10 minutes'
  ) then return jsonb_build_object('code', 'already_requested'); end if;

  insert into public.shipment_arrangements (store_id, order_id, package_id, choice, requested_by)
    values (v_store_id, p_order_id, p_package_id, p_choice, p_user_id)
    returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;

-- Setelah selesai, pesanan diambil ulang segera untuk statusnya dan satu menit kemudian untuk resinya.
create function public.finish_shipment(p_id uuid, p_status text, p_detail text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_request public.shipment_arrangements%rowtype;
begin
  if p_status is null or p_status not in ('succeeded', 'failed', 'unknown') then
    raise invalid_parameter_value using message = 'Shipment result is invalid';
  end if;
  update public.shipment_arrangements
    set status = p_status, detail = left(p_detail, 300), finished_at = now()
    where id = p_id and status = 'pending' returning * into v_request;
  if not found then return; end if;
  insert into wms_private.marketplace_events (store_id, external_order_id, delivery_key, available_at)
    select o.store_id, o.external_order_id, 'ship:' || p_id::text || ':' || o.external_order_id || ':' || d.minutes,
      now() + make_interval(mins => d.minutes)
    from public.orders o
    cross join (values (0), (1)) as d(minutes)
    where o.store_id = v_request.store_id
      and o.packages @> jsonb_build_array(jsonb_build_object('id', v_request.package_id))
  on conflict (store_id, delivery_key) do nothing;
end;
$$;

revoke all on function
  wms_private.shipping_enabled(uuid),
  public.get_shipping_stores(),
  public.set_store_shipping(uuid, boolean),
  public.get_shipment_request(uuid, text),
  public.begin_shipment(uuid, text, uuid, jsonb),
  public.finish_shipment(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.get_shipping_stores(), public.set_store_shipping(uuid, boolean) to authenticated;
grant execute on function
  public.get_shipment_request(uuid, text),
  public.begin_shipment(uuid, text, uuid, jsonb),
  public.finish_shipment(uuid, text, text)
  to service_role;

commit;
