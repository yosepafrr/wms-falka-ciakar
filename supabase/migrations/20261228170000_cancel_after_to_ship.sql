begin;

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
  elsif v_new = 'cancelled' and v_old is not null and v_old <> 'cancelled'
    -- Catatan masuk tetap tersedia setelah notifikasi dibaca atau dikirim.
    and exists (
      select 1 from public.order_notifications
      where order_id = new.id and kind = 'new_order'
    ) then
    insert into public.order_notifications (order_id, kind) values (new.id, 'cancelled')
      on conflict (order_id, kind) do nothing;
  end if;
  return null;
end;
$$;

commit;
