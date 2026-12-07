create schema wms_private;
revoke all on schema wms_private from public, anon, authenticated;

create type public.marketplace_platform as enum ('shopee', 'tiktok');

create table public.marketplace_stores (
  id uuid primary key default gen_random_uuid(),
  platform public.marketplace_platform not null,
  external_shop_id text not null,
  display_name text not null,
  unique (platform, external_shop_id)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.marketplace_stores (id),
  external_order_id text not null,
  source_status text not null,
  ordered_at timestamptz not null,
  source_updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  unique (store_id, external_order_id)
);

create index orders_feed_idx on public.orders (ordered_at desc, id desc);

alter table public.marketplace_stores enable row level security;
alter table public.orders enable row level security;
revoke all on public.marketplace_stores, public.orders from public, anon, authenticated;
grant select on public.marketplace_stores, public.orders to authenticated;

create policy warehouse_read_stores on public.marketplace_stores
  for select to authenticated using (exists (
    select 1 from public.profiles where id = (select auth.uid())
  ));

create policy warehouse_read_orders on public.orders
  for select to authenticated using (exists (
    select 1 from public.profiles where id = (select auth.uid())
  ));

create table wms_private.marketplace_authorizations (
  id uuid primary key default gen_random_uuid(),
  platform public.marketplace_platform not null,
  external_account_id text not null,
  encrypted_tokens text not null,
  unique (platform, external_account_id)
);

create table wms_private.marketplace_store_links (
  store_id uuid primary key references public.marketplace_stores (id) on delete cascade,
  authorization_id uuid not null references wms_private.marketplace_authorizations (id),
  shop_cipher text
);

create table wms_private.marketplace_auth_states (
  state_hash text primary key,
  platform public.marketplace_platform not null,
  expires_at timestamptz not null default (now() + interval '15 minutes')
);

create table wms_private.marketplace_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.marketplace_stores (id),
  delivery_key text not null,
  external_order_id text not null,
  source_updated_at timestamptz,
  received_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0 check (attempts between 0 and 6),
  claim_id uuid,
  lease_until timestamptz,
  last_error text,
  unique (store_id, delivery_key)
);

create index marketplace_events_due_idx on wms_private.marketplace_events (available_at, received_at)
  where status in ('pending', 'processing');

create function public.start_marketplace_authorization(p_platform public.marketplace_platform, p_state_hash text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from wms_private.marketplace_auth_states where expires_at <= now();
  insert into wms_private.marketplace_auth_states (state_hash, platform)
    values (p_state_hash, p_platform);
end;
$$;

create function public.consume_marketplace_authorization(p_platform public.marketplace_platform, p_state_hash text)
returns boolean language sql security definer set search_path = '' as $$
  with consumed as (
    delete from wms_private.marketplace_auth_states
    where state_hash = p_state_hash and platform = p_platform and expires_at > now()
    returning state_hash
  )
  select exists (select 1 from consumed);
$$;

create function public.connect_marketplace_stores(
  p_platform public.marketplace_platform, p_external_account_id text,
  p_encrypted_tokens text, p_shops jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  authorization_id uuid;
begin
  insert into wms_private.marketplace_authorizations (platform, external_account_id, encrypted_tokens)
    values (p_platform, p_external_account_id, p_encrypted_tokens)
    on conflict (platform, external_account_id) do update set encrypted_tokens = excluded.encrypted_tokens
    returning id into authorization_id;

  with incoming as (
    select * from jsonb_to_recordset(p_shops)
      as shop(external_shop_id text, display_name text, shop_cipher text)
  ), connected as (
    insert into public.marketplace_stores (platform, external_shop_id, display_name)
      select p_platform, external_shop_id, display_name from incoming
      on conflict (platform, external_shop_id) do update set display_name = excluded.display_name
      returning id, external_shop_id
  )
  insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher)
    select connected.id, authorization_id, incoming.shop_cipher
    from connected join incoming using (external_shop_id)
    on conflict (store_id) do update
      set authorization_id = excluded.authorization_id, shop_cipher = excluded.shop_cipher;
end;
$$;

create function public.enqueue_marketplace_event(
  p_platform public.marketplace_platform, p_shop_id text, p_order_id text,
  p_delivery_key text, p_updated_at timestamptz
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  linked_store uuid;
begin
  select s.id into linked_store
  from public.marketplace_stores s join wms_private.marketplace_store_links l on l.store_id = s.id
  where s.platform = p_platform and s.external_shop_id = p_shop_id;
  if linked_store is null then return false; end if;

  insert into wms_private.marketplace_events (store_id, external_order_id, delivery_key, source_updated_at)
    values (linked_store, p_order_id, p_delivery_key, p_updated_at)
    on conflict (store_id, delivery_key) do nothing;
  return true;
end;
$$;

create function public.claim_marketplace_event()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  next_event wms_private.marketplace_events%rowtype;
begin
  -- Satu pekerjaan aktif mencegah rotasi token dan pembaruan pesanan saling mendahului.
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;

  if exists (
    select 1 from wms_private.marketplace_events where status = 'processing' and lease_until > now()
  ) then return null; end if;

  update wms_private.marketplace_events
    set status = 'failed', last_error = 'lease_expired', claim_id = null, lease_until = null
    where status = 'processing' and lease_until <= now() and attempts >= 6;

  select * into next_event from wms_private.marketplace_events
    where (status = 'pending' and available_at <= now()) or (status = 'processing' and lease_until <= now())
    order by available_at, received_at, id limit 1 for update;
  if not found then return null; end if;

  update wms_private.marketplace_events
    set status = 'processing', attempts = attempts + 1, claim_id = gen_random_uuid(),
        lease_until = now() + interval '90 seconds'
    where id = next_event.id returning * into next_event;

  return (
    select jsonb_build_object(
      'eventId', next_event.id, 'claimId', next_event.claim_id, 'orderId', next_event.external_order_id,
      'sourceUpdatedAt', next_event.source_updated_at, 'platform', s.platform, 'shopId', s.external_shop_id,
      'authorizationId', a.id, 'accountId', a.external_account_id, 'shopCipher', l.shop_cipher,
      'encryptedTokens', a.encrypted_tokens
    )
    from public.marketplace_stores s
    join wms_private.marketplace_store_links l on l.store_id = s.id
    join wms_private.marketplace_authorizations a on a.id = l.authorization_id
    where s.id = next_event.store_id
  );
end;
$$;

create function public.rotate_marketplace_tokens(p_authorization_id uuid, p_previous text, p_replacement text)
returns boolean language sql security definer set search_path = '' as $$
  with replaced as (
    update wms_private.marketplace_authorizations set encrypted_tokens = p_replacement
    where id = p_authorization_id and encrypted_tokens = p_previous returning id
  )
  select exists (select 1 from replaced);
$$;

create function public.complete_marketplace_event(
  p_event_id uuid, p_claim_id uuid, p_source_status text, p_ordered_at timestamptz,
  p_source_updated_at timestamptz, p_items jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  event wms_private.marketplace_events%rowtype;
begin
  select * into event from wms_private.marketplace_events
    where id = p_event_id and claim_id = p_claim_id and status = 'processing' and lease_until > now()
    for update;
  if not found then return false; end if;

  insert into public.orders (store_id, external_order_id, source_status, ordered_at, source_updated_at, items)
    values (event.store_id, event.external_order_id, p_source_status, p_ordered_at, p_source_updated_at, p_items)
    on conflict (store_id, external_order_id) do update
      set source_status = excluded.source_status, ordered_at = excluded.ordered_at,
          source_updated_at = excluded.source_updated_at, items = excluded.items, synced_at = now()
      where orders.source_updated_at <= excluded.source_updated_at;

  update wms_private.marketplace_events set status = 'completed', claim_id = null, lease_until = null, last_error = null
    where id = event.id;
  return true;
end;
$$;

create function public.fail_marketplace_event(p_event_id uuid, p_claim_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update wms_private.marketplace_events
  set status = case when attempts >= 6 then 'failed' else 'pending' end,
      claim_id = null, lease_until = null, last_error = p_reason,
      available_at = now() + make_interval(secs => least(1800, 15 * (4 ^ (attempts - 1))::integer))
  where id = p_event_id and claim_id = p_claim_id and status = 'processing';
$$;

revoke all on function public.start_marketplace_authorization(public.marketplace_platform, text),
  public.consume_marketplace_authorization(public.marketplace_platform, text),
  public.connect_marketplace_stores(public.marketplace_platform, text, text, jsonb),
  public.enqueue_marketplace_event(public.marketplace_platform, text, text, text, timestamptz),
  public.claim_marketplace_event(), public.rotate_marketplace_tokens(uuid, text, text),
  public.complete_marketplace_event(uuid, uuid, text, timestamptz, timestamptz, jsonb),
  public.fail_marketplace_event(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.start_marketplace_authorization(public.marketplace_platform, text),
  public.consume_marketplace_authorization(public.marketplace_platform, text),
  public.connect_marketplace_stores(public.marketplace_platform, text, text, jsonb),
  public.enqueue_marketplace_event(public.marketplace_platform, text, text, text, timestamptz),
  public.claim_marketplace_event(), public.rotate_marketplace_tokens(uuid, text, text),
  public.complete_marketplace_event(uuid, uuid, text, timestamptz, timestamptz, jsonb),
  public.fail_marketplace_event(uuid, uuid, text) to service_role;
