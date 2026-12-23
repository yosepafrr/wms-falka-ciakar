-- WMS-040: Super Admin mengisi nama akun. Nama kosong menghapusnya.
begin;

create function public.set_wms_user_name(p_user_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_name text := nullif(btrim(regexp_replace(p_name, '\s+', ' ', 'g')), '');
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin') then
    raise insufficient_privilege using message = 'Super admin access is required';
  end if;
  if char_length(v_name) > 60 then
    raise check_violation using message = 'Name is too long';
  end if;

  update public.profiles set display_name = v_name where id = p_user_id;
  if not found then
    raise no_data_found using message = 'WMS profile was not found';
  end if;
end;
$$;

revoke all on function public.set_wms_user_name(uuid, text) from public, anon, authenticated;
grant execute on function public.set_wms_user_name(uuid, text) to authenticated;

commit;
