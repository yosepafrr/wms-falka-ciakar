alter table public.profiles alter column role set default 'guest';

create function wms_private.enroll_wms_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, role) values (new.id, 'guest')
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function wms_private.enroll_wms_profile() from public, anon, authenticated;

create trigger enroll_wms_profile
after insert on auth.users
for each row execute function wms_private.enroll_wms_profile();

insert into public.profiles (id, role)
select id, 'guest' from auth.users
on conflict (id) do nothing;

alter policy warehouse_read_stores on public.marketplace_stores using (exists (
  select 1 from public.profiles where id = (select auth.uid()) and role in ('warehouse_admin', 'owner', 'super_admin')
));
alter policy warehouse_read_orders on public.orders using (exists (
  select 1 from public.profiles where id = (select auth.uid()) and role in ('warehouse_admin', 'owner', 'super_admin')
));

alter policy owners_manage_master_products on public.master_products
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')))
  with check (exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')));
alter policy owners_read_marketplace_products on public.marketplace_products
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')));

create or replace function public.get_warehouse_orders(
  p_before_ordered_at timestamptz default null,
  p_before_id uuid default null
)
returns table (id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb, store_name text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status, eligible.items, s.display_name
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (
    select jsonb_agg(item order by line_number) as items
    from jsonb_array_elements(o.items) with ordinality as lines(item, line_number)
    join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  ) eligible
  where exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('warehouse_admin', 'owner', 'super_admin'))
    and eligible.items is not null
    and (p_before_ordered_at is null or (o.ordered_at, o.id) < (p_before_ordered_at, p_before_id))
  order by o.ordered_at desc, o.id desc
  limit 21;
$$;

create function public.list_wms_users(p_offset integer default 0)
returns table (id uuid, email text, display_name text, role public.profile_role)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin') then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;

  return query
    select p.id, u.email::text, p.display_name, p.role
    from public.profiles p join auth.users u on u.id = p.id
    order by p.created_at, p.id
    limit 51 offset greatest(p_offset, 0);
end;
$$;

create function public.set_wms_user_role(p_user_id uuid, p_role public.profile_role)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Serialisasi perubahan role agar dua Super Admin tidak saling mencabut akses.
  perform pg_advisory_xact_lock(840271, 1);
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin') then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  if p_user_id = auth.uid() then
    raise check_violation using message = 'Super admins cannot change their own role';
  end if;

  update public.profiles set role = p_role where id = p_user_id;
  if not found then
    raise no_data_found using message = 'WMS profile was not found';
  end if;
end;
$$;

revoke all on function public.list_wms_users(integer), public.set_wms_user_role(uuid, public.profile_role)
  from public, anon, authenticated;
grant execute on function public.list_wms_users(integer), public.set_wms_user_role(uuid, public.profile_role)
  to authenticated;
