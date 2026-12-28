begin;

-- Hanya berkas terenkripsi yang disimpan. Kunci dikirim langsung ke aplikasi Android.
create table wms_private.print_transfers (
  id uuid primary key,
  payload text not null check (length(payload) between 40 and 11184848),
  expires_at timestamptz not null default now() + interval '2 minutes'
);
alter table wms_private.print_transfers enable row level security;
revoke all on wms_private.print_transfers from public, anon, authenticated, service_role;

create function public.put_print_transfer(p_id uuid, p_payload text)
returns void language sql security definer set search_path = '' as $$
  insert into wms_private.print_transfers (id, payload) values (p_id, p_payload);
$$;

create function public.take_print_transfer(p_id uuid)
returns text language sql security definer set search_path = '' as $$
  delete from wms_private.print_transfers
  where id = p_id and expires_at > now()
  returning payload;
$$;

revoke all on function public.put_print_transfer(uuid, text), public.take_print_transfer(uuid)
  from public, anon, authenticated;
grant execute on function public.put_print_transfer(uuid, text), public.take_print_transfer(uuid)
  to service_role;

select cron.schedule('wms-print-cleanup', '* * * * *',
  'delete from wms_private.print_transfers where expires_at <= now()');
commit;
