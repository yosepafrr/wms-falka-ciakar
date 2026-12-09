begin;

insert into auth.users (id, email, encrypted_password) values
  ('d03c0000-0000-4000-8000-000000000001', 'super-admin@fixture.invalid', null),
  ('d03c0000-0000-4000-8000-000000000002', 'review-owner@fixture.invalid', 'fixture-password-hash'),
  ('d03c0000-0000-4000-8000-000000000003', 'review-guest@fixture.invalid', ''),
  ('d03c0000-0000-4000-8000-000000000004', 'review-warehouse@example.invalid', 'fixture-password-hash');

insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('wms-google-guest-fixture', 'd03c0000-0000-4000-8000-000000000003', '{}'::jsonb, 'google'),
  ('wms-google-warehouse-fixture', 'd03c0000-0000-4000-8000-000000000004', '{}'::jsonb, 'google');

update public.profiles set role = 'super_admin' where id = 'd03c0000-0000-4000-8000-000000000001';
update public.profiles set role = 'owner' where id = 'd03c0000-0000-4000-8000-000000000002';
update public.profiles set role = 'warehouse_admin' where id = 'd03c0000-0000-4000-8000-000000000004';

set local role authenticated;

do $$
declare
  caller_id text;
begin
  foreach caller_id in array array[
    'd03c0000-0000-4000-8000-000000000002',
    'd03c0000-0000-4000-8000-000000000003',
    'd03c0000-0000-4000-8000-000000000004'
  ] loop
    perform set_config('request.jwt.claim.sub', caller_id, true);
    begin
      perform public.list_wms_users();
      raise exception 'Non-super-admin unexpectedly listed users';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.set_wms_user_role('d03c0000-0000-4000-8000-000000000003', 'super_admin');
      raise exception 'Non-super-admin unexpectedly assigned a role';
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

set local request.jwt.claim.sub = 'd03c0000-0000-4000-8000-000000000001';

do $$
begin
  if not exists (
    select 1 from public.list_wms_users()
    where id = 'd03c0000-0000-4000-8000-000000000003' and role = 'guest'
  ) then
    raise exception 'Super admin could not see the new guest';
  end if;
  if exists (
    select 1
    from (values
      ('d03c0000-0000-4000-8000-000000000001'::uuid, true, false, false),
      ('d03c0000-0000-4000-8000-000000000002'::uuid, true, true, false),
      ('d03c0000-0000-4000-8000-000000000003'::uuid, true, false, true),
      ('d03c0000-0000-4000-8000-000000000004'::uuid, true, true, true)
    ) as expected(id, has_email, has_password, has_google)
    left join public.list_wms_users() as actual using (id)
    where (expected.has_email, expected.has_password, expected.has_google)
      is distinct from (actual.has_email, actual.has_password, actual.has_google)
  ) then
    raise exception 'User authentication method flags do not match the expected fixture';
  end if;
  if has_function_privilege('anon', 'public.list_wms_users(integer)', 'execute') then
    raise exception 'Anonymous users have execute permission on list_wms_users';
  end if;
  begin
    perform public.set_wms_user_role(auth.uid(), 'guest');
    raise exception 'Super admin unexpectedly changed their own role';
  exception when check_violation then null;
  end;
  perform public.set_wms_user_role('d03c0000-0000-4000-8000-000000000003', 'owner');
  if not exists (
    select 1 from public.list_wms_users()
    where id = 'd03c0000-0000-4000-8000-000000000003' and role = 'owner'
  ) then
    raise exception 'Super admin could not update a role';
  end if;
end;
$$;

insert into public.master_products (sku, display_name) values ('SUPER-ADMIN-FIXTURE', 'Produk uji');

rollback;
