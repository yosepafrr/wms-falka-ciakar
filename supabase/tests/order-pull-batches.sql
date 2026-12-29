begin;
insert into auth.users (id, email) values ('ab000000-0000-4000-8000-000000000001','batch@fixture.invalid');
update public.profiles set role = 'owner' where id = 'ab000000-0000-4000-8000-000000000001';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name)
values ('ab000000-0000-4000-8000-000000000002','shopee','batch-shop','Toko Uji');
insert into wms_private.marketplace_authorizations (id, platform, external_account_id, encrypted_tokens)
values ('ab000000-0000-4000-8000-000000000003','shopee','batch-shop','sealed');
insert into wms_private.marketplace_store_links (store_id, authorization_id)
values ('ab000000-0000-4000-8000-000000000002','ab000000-0000-4000-8000-000000000003');
set local request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000001';

do $$
declare
  shop uuid := 'ab000000-0000-4000-8000-000000000002';
  job jsonb;
  results jsonb;
  token uuid;
begin
  perform public.request_order_pull(shop, 3);
  job := public.claim_order_pull_job();
  perform public.complete_order_pull_page(shop, (job->>'claimId')::uuid,
    array(select 'batch-' || n from generate_series(1, 12) n), null);
  if public.request_order_pull(shop, 3) then raise exception 'Pull restarted during detail processing'; end if;
  perform public.enqueue_marketplace_event('shopee','batch-shop','urgent','hook-1',now());
  perform public.enqueue_marketplace_event('shopee','batch-shop','urgent','hook-2',now() - interval '1 minute');
  job := public.claim_marketplace_batch();
  token := (job->>'claimId')::uuid;
  if job->>'orderId' <> 'urgent' or jsonb_array_length(job->'orders') <> 10
    or public.claim_marketplace_batch() is not null then
    raise exception 'Priority, batch size or lease is wrong';
  end if;
  perform public.enqueue_marketplace_event('shopee','batch-shop','urgent','hook-3',now() + interval '1 second');
  select jsonb_object_agg(o->>'orderId',jsonb_build_object(
    'status','READY_TO_SHIP','orderedAt',now(),'updatedAt',now(),'items','[]'::jsonb,'shipping','{}'::jsonb))
    into results from jsonb_array_elements(job->'orders') o where o->>'orderId' <> 'batch-1';
  if public.finish_marketplace_batch(token, results) <> 9
    or public.finish_marketplace_batch(token, results) <> 0 then raise exception 'Partial batch or retry failed'; end if;
  if (select saved_orders from public.order_pull_status() where store_id = shop) <> 8
    or (select count(*) from wms_private.marketplace_events where status='completed' and external_order_id='urgent') <> 2
    or not exists (select 1 from wms_private.marketplace_events where delivery_key='hook-3' and status='pending')
    or not exists (select 1 from wms_private.marketplace_events where external_order_id='batch-1' and last_error='order_not_ready')
  then raise exception 'Progress, duplicate handling or new delivery is wrong'; end if;
end;
$$;
rollback;
