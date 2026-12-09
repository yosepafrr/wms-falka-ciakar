drop function public.list_wms_users(integer);

create function public.list_wms_users(p_offset integer default 0)
returns table (
  id uuid,
  email text,
  display_name text,
  role public.profile_role,
  has_email boolean,
  has_password boolean,
  has_google boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin') then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;

  return query
    select p.id, u.email::text, p.display_name, p.role,
      nullif(u.email, '') is not null,
      nullif(u.encrypted_password, '') is not null,
      exists (
        select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google'
      )
    from public.profiles p join auth.users u on u.id = p.id
    order by p.created_at, p.id
    limit 51 offset greatest(p_offset, 0);
end;
$$;

revoke all on function public.list_wms_users(integer) from public, anon, authenticated;
grant execute on function public.list_wms_users(integer) to authenticated;
