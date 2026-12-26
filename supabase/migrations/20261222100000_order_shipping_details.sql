-- WMS-006 dan WMS-010: tenggat kirim, pesan pembeli, layanan, kurir, dan paket dari detail pesanan marketplace.
begin;

alter table public.orders
  add column ship_by timestamptz,
  add column buyer_message text,
  add column shipping_service text,
  add column shipping_carrier text,
  -- [{"id": "...", "trackingNumber": "...", "carrier": "..."}]
  add column packages jsonb not null default '[]'::jsonb check (jsonb_typeof(packages) = 'array');

-- p_details opsional agar worker versi lama tetap berjalan dan tidak menghapus data pengiriman.
drop function public.complete_marketplace_event(uuid, uuid, text, timestamptz, timestamptz, jsonb);
create function public.complete_marketplace_event(
  p_event_id uuid, p_claim_id uuid, p_source_status text, p_ordered_at timestamptz,
  p_source_updated_at timestamptz, p_items jsonb, p_details jsonb default null
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  event wms_private.marketplace_events%rowtype;
begin
  select * into event from wms_private.marketplace_events
    where id = p_event_id and claim_id = p_claim_id and status = 'processing' and lease_until > now()
    for update;
  if not found then return false; end if;

  insert into public.orders as o (
    store_id, external_order_id, source_status, ordered_at, source_updated_at, items,
    ship_by, buyer_message, shipping_service, shipping_carrier, packages
  )
    values (
      event.store_id, event.external_order_id, p_source_status, p_ordered_at, p_source_updated_at, p_items,
      (p_details->>'shipBy')::timestamptz, nullif(btrim(p_details->>'buyerMessage'), ''),
      p_details->>'shippingService', p_details->>'shippingCarrier', coalesce(p_details->'packages', '[]'::jsonb)
    )
    on conflict (store_id, external_order_id) do update
      set source_status = excluded.source_status, ordered_at = excluded.ordered_at,
          source_updated_at = excluded.source_updated_at, items = excluded.items, synced_at = now(),
          ship_by = case when p_details is null then o.ship_by else excluded.ship_by end,
          buyer_message = case when p_details is null then o.buyer_message else excluded.buyer_message end,
          shipping_service = case when p_details is null then o.shipping_service else excluded.shipping_service end,
          shipping_carrier = case when p_details is null then o.shipping_carrier else excluded.shipping_carrier end,
          packages = case when p_details is null then o.packages else excluded.packages end
      where o.source_updated_at <= excluded.source_updated_at;

  update wms_private.marketplace_events set status = 'completed', claim_id = null, lease_until = null, last_error = null
    where id = event.id;
  return true;
end;
$$;

revoke all on function
  public.complete_marketplace_event(uuid, uuid, text, timestamptz, timestamptz, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.complete_marketplace_event(uuid, uuid, text, timestamptz, timestamptz, jsonb, jsonb)
  to service_role;

-- 'overdue' = tenggat sudah lewat, 'today' = tenggat jatuh hari ini menurut WIB. Hanya untuk pesanan yang belum dikirim.
create function wms_private.due_status(p_ship_by timestamptz, p_group text, p_now timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_ship_by is null or p_group not in ('ready', 'arranged', 'packed') then null
    when p_ship_by < p_now then 'overdue'
    when (p_ship_by at time zone 'Asia/Jakarta')::date = (p_now at time zone 'Asia/Jakarta')::date then 'today'
  end;
$$;

revoke all on function wms_private.due_status(timestamptz, text, timestamptz) from public, anon, authenticated;

commit;
