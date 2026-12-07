do $$
declare
  enrolled_user constant uuid := '7abc0000-0000-4000-8000-000000000001';
  excluded_user constant uuid := '7abc0000-0000-4000-8000-000000000002';
  test_order constant text := 'MARKETPLACE-RLS-FIXTURE';
  test_store uuid;
begin
  insert into auth.users (id, email) values
    (enrolled_user, 'marketplace-access@example.invalid'),
    (excluded_user, 'marketplace-denied@example.invalid');
  insert into public.profiles (id) values (enrolled_user);
  insert into public.marketplace_stores (platform, external_shop_id, display_name)
    values ('shopee', 'rls-fixture', 'Toko Uji RLS') returning id into test_store;
  insert into public.orders (store_id, external_order_id, source_status, ordered_at, source_updated_at, items)
    values (test_store, test_order, 'READY_TO_SHIP', now(), now(), '[]');

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', excluded_user)::text, true);
  if exists (select 1 from public.orders where external_order_id = test_order)
    or exists (select 1 from public.marketplace_stores where id = test_store) then
    raise exception 'An account without a warehouse profile read marketplace data';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', enrolled_user)::text, true);
  if not exists (select 1 from public.orders where external_order_id = test_order)
    or not exists (select 1 from public.marketplace_stores where id = test_store) then
    raise exception 'A warehouse profile could not read marketplace data';
  end if;

  begin
    update public.orders set source_status = 'CANCELLED' where external_order_id = test_order;
    raise exception 'A warehouse profile unexpectedly updated an order';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.claim_marketplace_event();
    raise exception 'A warehouse profile unexpectedly accessed the worker queue';
  exception when insufficient_privilege then
    null;
  end;

  -- Kembalikan fixture dalam subtransaksi agar tes dapat dijalankan ulang.
  raise sqlstate 'Z0001' using message = 'Rollback successful test fixtures';
exception when sqlstate 'Z0001' then
  null;
end;
$$;
