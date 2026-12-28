-- WMS-043: IN_CANCEL menandakan pengajuan pembatalan.
begin;

CREATE OR REPLACE FUNCTION wms_private.order_status_group(p_platform marketplace_platform, p_status text, p_packed boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_platform = 'shopee' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'READY_TO_SHIP' then case when p_packed then 'packed' else 'ready' end
      when 'PROCESSED' then case when p_packed then 'packed' else 'arranged' end
      when 'RETRY_SHIP' then 'failed'
      when 'SHIPPED' then 'shipped'
      when 'TO_CONFIRM_RECEIVE' then 'shipped'
      when 'COMPLETED' then 'completed'
      when 'IN_CANCEL' then case when p_packed then 'packed' else 'ready' end
      when 'CANCELLED' then 'cancelled'
      when 'TO_RETURN' then 'returned'
      else 'other'
    end
    when p_platform = 'tiktok' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'ON_HOLD' then 'unpaid'
      when 'AWAITING_SHIPMENT' then case when p_packed then 'packed' else 'ready' end
      when 'PARTIALLY_SHIPPING' then case when p_packed then 'packed' else 'arranged' end
      when 'AWAITING_COLLECTION' then case when p_packed then 'packed' else 'arranged' end
      when 'IN_TRANSIT' then 'shipped'
      when 'DELIVERED' then 'completed'
      when 'COMPLETED' then 'completed'
      when 'CANCELLED' then 'cancelled'
      else 'other'
    end
    when p_platform = 'manual' then case p_status
      when 'READY' then case when p_packed then 'packed' else 'ready' end
      when 'COMPLETED' then 'completed'
      when 'CANCELLED' then 'cancelled'
      else 'other'
    end
    else 'other'
  end;
$function$;

CREATE OR REPLACE FUNCTION wms_private.is_awaiting_packing(p_platform marketplace_platform, p_status text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_platform
    when 'shopee' then p_status in ('READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP', 'IN_CANCEL')
    when 'tiktok' then p_status in ('AWAITING_SHIPMENT', 'PARTIALLY_SHIPPING', 'AWAITING_COLLECTION')
    when 'manual' then p_status = 'READY'
    else false
  end;
$function$;

-- Sinkronkan penanda untuk worker lama dan baru.
create function wms_private.sync_shopee_cancellation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.marketplace_stores where id = new.store_id and platform = 'shopee') then
    new.cancel_requested := new.source_status = 'IN_CANCEL';
  end if;
  return new;
end;
$$;
revoke all on function wms_private.sync_shopee_cancellation() from public, anon, authenticated;
create trigger sync_shopee_cancellation
before insert or update of source_status on public.orders
for each row execute function wms_private.sync_shopee_cancellation();

-- Hapus notifikasi batal yang keliru agar pembatalan final dapat diberitahukan sekali.
delete from public.order_notifications n using public.orders o, public.marketplace_stores s
where n.order_id = o.id and o.store_id = s.id and s.platform = 'shopee'
  and o.source_status = 'IN_CANCEL' and n.kind = 'cancelled';

update public.orders o set cancel_requested = true
from public.marketplace_stores s
where o.store_id = s.id and s.platform = 'shopee' and o.source_status = 'IN_CANCEL';

create or replace function wms_private.notify_order_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_platform public.marketplace_platform;
  v_old text;
  v_new text;
begin
  select platform into v_platform from public.marketplace_stores where id = new.store_id;
  v_new := wms_private.order_status_group(v_platform, new.source_status, false);
  if tg_op = 'UPDATE' then
    v_old := wms_private.order_status_group(v_platform, old.source_status, false);
  end if;

  if v_platform = 'shopee' and new.source_status = 'IN_CANCEL' then
    return null;
  elsif v_new in ('ready', 'arranged') then
    insert into public.order_notifications (order_id, kind) values (new.id, 'new_order')
      on conflict (order_id, kind) do nothing;
  elsif v_new = 'cancelled' and v_old is not null and v_old <> 'cancelled' then
    insert into public.order_notifications (order_id, kind) values (new.id, 'cancelled')
      on conflict (order_id, kind) do nothing;
  end if;
  return null;
end;
$$;

-- Pengiriman tidak bisa diatur saat status IN_CANCEL.
-- Hanya service_role yang menerima token terenkripsi.
create or replace function public.get_shipment_request(p_order_id uuid, p_package_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.get_label_request(p_order_id, p_package_id) || jsonb_build_object(
    'ready', (s.platform = 'shopee' and o.source_status = 'READY_TO_SHIP')
      or (s.platform = 'tiktok' and o.source_status = 'AWAITING_SHIPMENT'),
    'enabled', wms_private.shipping_enabled(s.id)
  )
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  where o.id = p_order_id;
$$;

-- Izin, status, dan permintaan ganda diperiksa ulang di dalam kunci sebelum aksi dikirim ke marketplace.
create or replace function public.begin_shipment(p_order_id uuid, p_package_id text, p_user_id uuid, p_choice jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store_id uuid;
  v_ready boolean;
  v_id uuid;
begin
  select o.store_id, (s.platform = 'shopee' and o.source_status = 'READY_TO_SHIP')
      or (s.platform = 'tiktok' and o.source_status = 'AWAITING_SHIPMENT')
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

commit;
