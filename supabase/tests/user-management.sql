begin;

insert into auth.users (id, email) values
  ('d03c0000-0000-4000-8000-000000000001', 'super-admin@fixture.invalid'),
  ('d03c0000-0000-4000-8000-000000000002', 'review-owner@fixture.invalid'),
  ('d03c0000-0000-4000-8000-000000000003', 'review-guest@fixture.invalid'),
  ('d03c0000-0000-4000-8000-000000000004', 'review-warehouse@example.invalid');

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
