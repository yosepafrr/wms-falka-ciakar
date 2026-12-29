begin;
drop function public.list_marketplace_catalog(uuid, text, integer);
create or replace function public.list_marketplace_catalog(p_store_id uuid, p_search text default '', p_offset integer default 0)
returns table(id uuid, display_name text, source_status text, image_url text, variant_count integer, synced_at timestamptz, master_count integer, total_count bigint)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.display_name, p.source_status, p.images[1], jsonb_array_length(p.variants), p.synced_at,
    (select count(*)::integer from jsonb_array_elements(p.variants) v
      join public.master_products m on lower(m.sku) = lower(btrim(v->>'sku'))
        and (m.seller_store_id is null or m.seller_store_id = p.store_id)),
    count(*) over ()
  from public.marketplace_catalog_products p
  where p.store_id = p_store_id and (
    p_search = '' or strpos(lower(p.display_name), lower(p_search)) > 0 or exists (
      select 1 from jsonb_array_elements(p.variants) v where strpos(lower(v->>'sku'), lower(p_search)) > 0
    )
  ) order by p.display_name, p.id limit 21 offset greatest(p_offset, 0);
$$;


revoke all on function public.list_marketplace_catalog(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_marketplace_catalog(uuid, text, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
