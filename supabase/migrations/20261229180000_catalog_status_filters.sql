begin;

-- Satu hasil untuk hitungan tab dan halaman agar keduanya memakai filter serta snapshot yang sama.
create function public.get_catalog_page(
  p_store_id uuid, p_search text, p_status text, p_offset integer
)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with matched as materialized (
    select p.id, p.display_name,
      case s.platform
        when 'shopee' then case p.source_status
          when 'NORMAL' then 'live'
          when 'BANNED' then 'action'
          when 'REVIEWING' then 'review'
          when 'UNLIST' then 'inactive'
          else 'unknown' end
        when 'tiktok' then case p.source_status
          when 'ACTIVATE' then 'live'
          when 'PENDING' then 'review'
          when 'FAILED' then 'action'
          when 'PLATFORM_DEACTIVATED' then 'action'
          when 'FREEZE' then 'action'
          when 'SELLER_DEACTIVATED' then 'inactive'
          when 'DRAFT' then 'draft'
          when 'DELETED' then 'deleted'
          else 'unknown' end
        else 'unknown'
      end as status
    from public.marketplace_catalog_products p
    join public.marketplace_stores s on s.id = p.store_id
    where p.store_id = p_store_id and (
      p_search = '' or strpos(lower(p.display_name), lower(p_search)) > 0 or exists (
        select 1 from jsonb_array_elements(p.variants) v where strpos(lower(v->>'sku'), lower(p_search)) > 0
      )
    )
  ), page as (
    select id, display_name from matched
    where p_status = 'all' or status = p_status
    order by display_name, id limit 21 offset greatest(p_offset, 0)
  ), products as (
    select p.id, p.display_name, p.source_status, p.images[1] as image_url,
      jsonb_array_length(p.variants) as variant_count, p.synced_at,
      (select count(*) from jsonb_array_elements(p.variants) v
        join public.master_products m on lower(m.sku) = lower(btrim(v->>'sku'))
          and (m.seller_store_id is null or m.seller_store_id = p.store_id)) as master_count
    from page join public.marketplace_catalog_products p on p.id = page.id
  )
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, total)
      from (select status, count(*) as total from matched group by status) totals), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(products order by display_name, id) from products), '[]'::jsonb)
  );
$$;
revoke all on function public.get_catalog_page(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.get_catalog_page(uuid, text, text, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
