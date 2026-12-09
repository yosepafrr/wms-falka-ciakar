do $$
begin
  insert into auth.users (id, email) values
    ('b4f50000-0000-4000-8000-000000000001', 'profile-one@example.invalid'),
    ('b4f50000-0000-4000-8000-000000000002', 'profile-two@example.invalid'),
    ('b4f50000-0000-4000-8000-000000000003', 'profile-none@example.invalid');

  insert into public.profiles (id, display_name) values
    ('b4f50000-0000-4000-8000-000000000001', 'Akun Uji Satu'),
    ('b4f50000-0000-4000-8000-000000000002', 'Akun Uji Dua')
  on conflict (id) do update set display_name = excluded.display_name;

  execute 'set local role anon';

  begin
    perform 1 from public.profiles;
    raise exception 'Anonymous role unexpectedly read profiles';
  exception when insufficient_privilege then
    null;
  end;

  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', '{"sub":"b4f50000-0000-4000-8000-000000000001","role":"authenticated"}', true);

  if (select array_agg(id) from public.profiles)
    is distinct from array['b4f50000-0000-4000-8000-000000000001'::uuid] then
    raise exception 'Authenticated role did not see exactly its own profile';
  end if;

  begin
    update public.profiles set display_name = 'Unexpected change' where id = auth.uid();
    raise exception 'Authenticated role unexpectedly updated a profile';
  exception when insufficient_privilege then
    null;
  end;
  perform set_config('request.jwt.claims', '{"sub":"b4f50000-0000-4000-8000-000000000003","role":"authenticated"}', true);

  if (select role from public.profiles where id = auth.uid()) is distinct from 'guest' then
    raise exception 'New account did not receive a guest profile';
  end if;

  begin
    insert into public.profiles (id) values (auth.uid());
    raise exception 'Authenticated role unexpectedly provisioned itself';
  exception when insufficient_privilege then
    null;
  end;

  -- Batalkan fixture dalam subtransaksi agar pemeriksaan dapat dijalankan ulang.
  raise sqlstate 'Z0001' using message = 'Rollback successful test fixtures';
exception when sqlstate 'Z0001' then
  null;
end;
$$;
