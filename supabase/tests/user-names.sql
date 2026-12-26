begin;

insert into auth.users (id, email) values
  ('df000000-0000-4000-8000-000000000001', 'names-admin@fixture.invalid'),
  ('df000000-0000-4000-8000-000000000002', 'names-hanca@fixture.invalid'),
  ('df000000-0000-4000-8000-000000000003', 'names-owner@fixture.invalid');
update public.profiles set role = 'super_admin' where id = 'df000000-0000-4000-8000-000000000001';
update public.profiles set role = 'pic_hanca' where id = 'df000000-0000-4000-8000-000000000002';
update public.profiles set role = 'owner' where id = 'df000000-0000-4000-8000-000000000003';

create function pg_temp.name_of() returns text language sql security definer as $$
  select display_name from public.profiles where id = 'df000000-0000-4000-8000-000000000002';
$$;

set local role authenticated;
do $$
declare v_id uuid;
begin
  perform set_config('request.jwt.claim.sub', 'df000000-0000-4000-8000-000000000001', true);
  perform public.set_wms_user_name('df000000-0000-4000-8000-000000000002', '  Siti   Aminah ');
  if pg_temp.name_of() is distinct from 'Siti Aminah' then raise exception 'Name was not saved'; end if;
  begin
    perform public.set_wms_user_name('df000000-0000-4000-8000-000000000002', repeat('a', 61));
    raise exception 'Long name was accepted';
  exception when check_violation then null; end;
  begin
    perform public.set_wms_user_name('df000000-0000-4000-8000-00000000ffff', 'Siapa');
    raise exception 'Unknown user was accepted';
  exception when no_data_found then null; end;

  -- Role lain tidak bisa mengganti nama, termasuk namanya sendiri.
  foreach v_id in array array['df000000-0000-4000-8000-000000000002', 'df000000-0000-4000-8000-000000000003']::uuid[] loop
    perform set_config('request.jwt.claim.sub', v_id::text, true);
    begin
      perform public.set_wms_user_name('df000000-0000-4000-8000-000000000002', 'Lain');
      raise exception 'Name was changed without access';
    exception when insufficient_privilege then null; end;
  end loop;

  perform set_config('request.jwt.claim.sub', 'df000000-0000-4000-8000-000000000001', true);
  perform public.set_wms_user_name('df000000-0000-4000-8000-000000000002', ' ');
  if pg_temp.name_of() is not null then raise exception 'Empty name was not cleared'; end if;
end;
$$;

rollback;
