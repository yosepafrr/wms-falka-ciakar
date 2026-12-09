create table public.marketplace_catalog_products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.marketplace_stores(id) on delete cascade,
  external_product_id text not null,
  display_name text not null,
  description text,
  category text,
  source_status text,
  images text[] not null,
  variants jsonb not null check (jsonb_typeof(variants) = 'array'),
  synced_at timestamptz not null default now(),
  unique (store_id, external_product_id)
);

create index marketplace_catalog_display_idx
  on public.marketplace_catalog_products (store_id, display_name, id);

alter table public.marketplace_catalog_products enable row level security;
revoke all on public.marketplace_catalog_products from public, anon, authenticated;
grant select on public.marketplace_catalog_products to authenticated;
create policy management_read_catalog on public.marketplace_catalog_products
  for select to authenticated using (exists (
    select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')
  ));

create table wms_private.catalog_sync_jobs (
  store_id uuid not null references wms_private.marketplace_store_links(store_id) on delete cascade,
  product_id text not null default '',
  cursor text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  claim_id uuid,
  lease_until timestamptz,
  finished_at timestamptz,
  last_error text,
  primary key (store_id, product_id)
);
create index catalog_sync_due_idx on wms_private.catalog_sync_jobs (available_at, store_id, product_id)
  where status in ('pending', 'processing');

create function wms_private.enqueue_catalog(p_store_id uuid, p_product_ids text[])
returns integer language sql security definer set search_path = '' as $$
  with queued as (
    insert into wms_private.catalog_sync_jobs (store_id, product_id)
      select distinct p_store_id, product_id from unnest(p_product_ids) as ids(product_id)
    on conflict (store_id, product_id) do update
      set status = 'pending', attempts = 0, available_at = now(), cursor = null,
          claim_id = null, lease_until = null, last_error = null
      where catalog_sync_jobs.status in ('completed', 'failed')
    returning 1
  ) select count(*)::integer from queued;
$$;

create function wms_private.enqueue_new_store_catalog()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform wms_private.enqueue_catalog(new.store_id, array['']);
  return new;
end;
$$;

create trigger enqueue_new_store_catalog after insert on wms_private.marketplace_store_links
  for each row execute function wms_private.enqueue_new_store_catalog();

create function wms_private.enqueue_daily_catalog()
returns void language sql security definer set search_path = '' as $$
  select wms_private.enqueue_catalog(store_id, array['']) from wms_private.marketplace_store_links;
$$;

create function public.request_catalog_sync(p_store_id uuid, p_product_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  ids text[];
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'super_admin')) then
    raise insufficient_privilege using message = 'Catalog management access is required';
  end if;
  if not exists (select 1 from wms_private.marketplace_store_links where store_id = p_store_id) then
    raise no_data_found using message = 'Marketplace store is not linked';
  end if;
  if p_product_ids is null then return wms_private.enqueue_catalog(p_store_id, array['']); end if;
  if cardinality(p_product_ids) not between 1 and 50 then
    raise invalid_parameter_value using message = 'Select between one and fifty products';
  end if;
  select array_agg(external_product_id) into ids from public.marketplace_catalog_products
    where store_id = p_store_id and id = any(p_product_ids);
  if coalesce(cardinality(ids), 0) <> cardinality(p_product_ids) then
    raise invalid_parameter_value using message = 'Products must belong to the selected store';
  end if;
  return wms_private.enqueue_catalog(p_store_id, ids);
end;
$$;

create function public.list_marketplace_catalog(p_store_id uuid, p_search text default '', p_offset integer default 0)
returns table(id uuid, display_name text, source_status text, image_url text, variant_count integer, synced_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.display_name, p.source_status, p.images[1], jsonb_array_length(p.variants), p.synced_at
  from public.marketplace_catalog_products p
  where p.store_id = p_store_id and (
    p_search = '' or strpos(lower(p.display_name), lower(p_search)) > 0 or exists (
      select 1 from jsonb_array_elements(p.variants) v where strpos(lower(v->>'sku'), lower(p_search)) > 0
    )
  ) order by p.display_name, p.id limit 21 offset greatest(p_offset, 0);
$$;

create function public.catalog_sync_status(p_store_id uuid)
returns table(pending integer, failed integer, last_synced_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'super_admin')) then
    raise insufficient_privilege using message = 'Catalog management access is required';
  end if;
  return query select (count(*) filter (where j.status in ('pending','processing')))::integer,
    (count(*) filter (where j.status = 'failed'))::integer,
    max(j.finished_at)
    from wms_private.catalog_sync_jobs j where j.store_id = p_store_id;
end;
$$;

create function public.claim_catalog_job()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.catalog_sync_jobs%rowtype;
begin
  -- Slot yang sama menjaga token akun dari dua refresh marketplace bersamaan.
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.marketplace_events where
    (status = 'processing' and lease_until > now()) or (status = 'pending' and available_at <= now()))
    or exists (select 1 from wms_private.catalog_sync_jobs where status = 'processing' and lease_until > now())
  then return null; end if;

  update wms_private.catalog_sync_jobs set status = 'failed', claim_id = null, lease_until = null, last_error = 'lease_expired'
    where status = 'processing' and lease_until <= now() and attempts >= 6;

  select * into job from wms_private.catalog_sync_jobs
    where (status = 'pending' and available_at <= now()) or (status = 'processing' and lease_until <= now())
    order by available_at, store_id, product_id limit 1 for update;
  if not found then return null; end if;

  update wms_private.catalog_sync_jobs set status = 'processing', attempts = attempts + 1,
    claim_id = gen_random_uuid(), lease_until = now() + interval '90 seconds'
    where store_id = job.store_id and product_id = job.product_id returning * into job;

  return (select jsonb_build_object('storeId', job.store_id, 'productId', job.product_id,
    'cursor', job.cursor, 'claimId', job.claim_id, 'platform', s.platform, 'shopId', s.external_shop_id,
    'shopCipher', l.shop_cipher, 'authorizationId', a.id, 'accountId', a.external_account_id,
    'encryptedTokens', a.encrypted_tokens)
    from wms_private.marketplace_store_links l join public.marketplace_stores s on s.id = l.store_id
    join wms_private.marketplace_authorizations a on a.id = l.authorization_id where l.store_id = job.store_id);
end;
$$;

create function public.complete_catalog_job(
  p_store_id uuid, p_product_id text, p_claim_id uuid,
  p_product jsonb default null, p_discovered_ids text[] default null, p_next_cursor text default null
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job wms_private.catalog_sync_jobs%rowtype;
begin
  select * into job from wms_private.catalog_sync_jobs
    where store_id = p_store_id and product_id = p_product_id and claim_id = p_claim_id
      and status = 'processing' and lease_until > now() for update;
  if not found then return false; end if;

  if job.product_id = '' then
    if p_next_cursor is not null and p_next_cursor = job.cursor then
      raise invalid_parameter_value using message = 'Catalog paging did not advance';
    end if;
    perform wms_private.enqueue_catalog(p_store_id, p_discovered_ids);
  else
    insert into public.marketplace_catalog_products
      (store_id, external_product_id, display_name, description, category, source_status, images, variants)
    select p_store_id, p_product_id, p.display_name, p.description, p.category, p.source_status, p.images, p.variants
      from jsonb_populate_record(null::public.marketplace_catalog_products, p_product) p
    on conflict (store_id, external_product_id) do update set
      display_name = excluded.display_name, description = excluded.description, category = excluded.category,
      source_status = excluded.source_status, images = excluded.images, variants = excluded.variants, synced_at = now();
  end if;

  update wms_private.catalog_sync_jobs set status = case when p_next_cursor is null then 'completed' else 'pending' end,
    cursor = p_next_cursor, attempts = 0, available_at = now(), claim_id = null, lease_until = null, last_error = null,
    finished_at = case when job.product_id <> '' then now() else job.finished_at end
    where store_id = job.store_id and product_id = job.product_id;
  return true;
end;
$$;

create function public.fail_catalog_job(p_store_id uuid, p_product_id text, p_claim_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update wms_private.catalog_sync_jobs set status = case when attempts >= 6 then 'failed' else 'pending' end,
    available_at = now() + make_interval(secs => least(1800, 15 * (4 ^ (attempts - 1))::integer)),
    claim_id = null, lease_until = null, last_error = p_reason
  where store_id = p_store_id and product_id = p_product_id and claim_id = p_claim_id and status = 'processing';
$$;

-- Pertahankan kontrak worker pesanan sambil berbagi slot pemrosesan dengan katalog.
alter function public.claim_marketplace_event() set schema wms_private;
create function public.claim_marketplace_event()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not pg_try_advisory_xact_lock(884572103) then return null; end if;
  if exists (select 1 from wms_private.catalog_sync_jobs where status = 'processing' and lease_until > now())
  then return null; end if;
  return wms_private.claim_marketplace_event();
end;
$$;

revoke all on function wms_private.claim_marketplace_event(), wms_private.enqueue_catalog(uuid, text[]),
  wms_private.enqueue_new_store_catalog(), wms_private.enqueue_daily_catalog()
  from public, anon, authenticated, service_role;
revoke all on function public.request_catalog_sync(uuid, uuid[]), public.catalog_sync_status(uuid),
  public.list_marketplace_catalog(uuid, text, integer), public.claim_catalog_job(), public.claim_marketplace_event(),
  public.complete_catalog_job(uuid, text, uuid, jsonb, text[], text), public.fail_catalog_job(uuid, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.request_catalog_sync(uuid, uuid[]), public.catalog_sync_status(uuid),
  public.list_marketplace_catalog(uuid, text, integer) to authenticated;
grant execute on function public.claim_catalog_job(), public.claim_marketplace_event(),
  public.complete_catalog_job(uuid, text, uuid, jsonb, text[], text), public.fail_catalog_job(uuid, text, uuid, text)
  to service_role;

-- pg_cron di Supabase memakai UTC. Antrean diproses oleh jadwal worker yang sudah ada.
select cron.schedule('marketplace-catalog-daily', '59 16 * * *', 'select wms_private.enqueue_daily_catalog()');
