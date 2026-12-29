begin;

-- Webhook didahulukan, tetap memakai satu slot sinkronisasi dan satu sewa token.
create or replace function wms_private.claim_marketplace_event()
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
    order by (delivery_key like 'pull:%' or delivery_key like 'return:%'),
      available_at, received_at, id limit 1 for update;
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

create function public.claim_marketplace_batch()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  first_job jsonb;
  first_event wms_private.marketplace_events%rowtype;
  orders jsonb;
begin
  first_job := public.claim_marketplace_event();
  if first_job is null then return null; end if;
  select * into strict first_event from wms_private.marketplace_events
    where id = (first_job->>'eventId')::uuid;

  -- Ambil maksimum sepuluh ID unik satu toko. Pengiriman baru setelah klaim tetap di antrean.
  with candidates as (
    select e.external_order_id,
      bool_and(e.delivery_key like 'pull:%' or e.delivery_key like 'return:%') as background,
      min(e.available_at) as due
    from wms_private.marketplace_events e
    where e.store_id = first_event.store_id and e.status = 'pending' and e.available_at <= now()
      and e.external_order_id <> first_event.external_order_id
    group by e.external_order_id
    order by background, due, e.external_order_id
    limit 9
  )
  update wms_private.marketplace_events e
    set status = 'processing', claim_id = first_event.claim_id,
        lease_until = first_event.lease_until, attempts = e.attempts + 1
    where e.store_id = first_event.store_id and e.status = 'pending' and e.available_at <= now()
      and (e.external_order_id = first_event.external_order_id
        or e.external_order_id in (select external_order_id from candidates));

  select jsonb_agg(jsonb_build_object('orderId', q.external_order_id, 'sourceUpdatedAt', q.updated_at)
    order by q.external_order_id) into orders
  from (
    select external_order_id, max(source_updated_at) as updated_at
    from wms_private.marketplace_events where claim_id = first_event.claim_id
    group by external_order_id
  ) q;
  return first_job || jsonb_build_object('orders', orders);
end;
$$;

-- Simpan satu kali per ID, lalu tuntaskan semua event yang ikut dalam klaim itu.
create function public.finish_marketplace_batch(p_claim_id uuid, p_results jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  job record;
  result jsonb;
  saved integer := 0;
begin
  for job in
    select external_order_id, (array_agg(id order by received_at, id))[1] as event_id,
      max(source_updated_at) as updated_at
    from wms_private.marketplace_events
    where claim_id = p_claim_id and status = 'processing' and lease_until > now()
    group by external_order_id
  loop
    result := p_results->job.external_order_id;
    if result->>'status' is null or (result->>'updatedAt')::timestamptz < job.updated_at then
      perform public.fail_marketplace_event(e.id, p_claim_id, coalesce(result->>'reason', 'order_not_ready'))
      from wms_private.marketplace_events e
      where e.claim_id = p_claim_id and e.external_order_id = job.external_order_id;
    elsif public.complete_marketplace_event(job.event_id, p_claim_id, result->>'status',
      (result->>'orderedAt')::timestamptz, (result->>'updatedAt')::timestamptz,
      result->'items', result->'shipping') then
      update wms_private.marketplace_events set status = 'completed', claim_id = null,
        lease_until = null, last_error = null
      where claim_id = p_claim_id and external_order_id = job.external_order_id;
      saved := saved + 1;
    end if;
  end loop;
  return saved;
end;
$$;

revoke all on function public.claim_marketplace_batch(), public.finish_marketplace_batch(uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.claim_marketplace_batch(), public.finish_marketplace_batch(uuid,jsonb)
  to service_role;

create or replace function public.request_order_pull(p_store_id uuid, p_days integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  queued boolean;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'super_admin')) then
    raise insufficient_privilege using message = 'Order pull access is required';
  end if;
  -- Shopee membatasi rentang get_order_list hingga 15 hari.
  if p_days is null or p_days not between 1 and 15 then
    raise invalid_parameter_value using message = 'Select between one and fifteen days';
  end if;
  if not exists (select 1 from wms_private.marketplace_store_links where store_id = p_store_id) then
    raise no_data_found using message = 'Marketplace store is not linked';
  end if;

  with requested as (
    insert into wms_private.order_pull_jobs (store_id, window_from, window_to)
      values (p_store_id, now() - make_interval(days => p_days), now())
    on conflict (store_id) do update set
      window_from = excluded.window_from, window_to = excluded.window_to, cursor = null,
      status = 'pending', attempts = 0, found_orders = 0, requested_at = now(), available_at = now(),
      claim_id = null, lease_until = null, finished_at = null, last_error = null
      where order_pull_jobs.status in ('completed', 'failed')
        and not exists (
          select 1 from wms_private.marketplace_events e
          where e.store_id = p_store_id and e.status in ('pending', 'processing')
            and e.delivery_key like 'pull:' || extract(epoch from order_pull_jobs.requested_at)::bigint || ':%'
        )
    returning 1
  ) select exists (select 1 from requested) into queued;
  return queued;
end;
$$;

drop function public.order_pull_status();
create function public.order_pull_status()
returns table(
  store_id uuid, status text, window_from timestamptz, window_to timestamptz,
  found_orders integer, saved_orders integer, failed_orders integer, requested_at timestamptz, finished_at timestamptz, last_error text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'super_admin')) then
    raise insufficient_privilege using message = 'Order pull access is required';
  end if;
  return query select j.store_id, j.status, j.window_from, j.window_to, j.found_orders, progress.saved, progress.failed,
    j.requested_at, j.finished_at, j.last_error
    from wms_private.order_pull_jobs j
    cross join lateral (
      select count(*) filter (where e.status = 'completed')::integer as saved,
        count(*) filter (where e.status = 'failed')::integer as failed
      from wms_private.marketplace_events e
      where e.store_id = j.store_id
        and e.delivery_key like 'pull:' || extract(epoch from j.requested_at)::bigint || ':%'
    ) progress;
end;
$$;

revoke all on function public.order_pull_status() from public, anon, authenticated;
grant execute on function public.order_pull_status() to authenticated;

commit;
