-- Varian toko yang SKU-nya kosong atau tidak sama persis dengan Produk Master (WMS-027, ADR-008).
-- Aturan cocoknya sama dengan wms_private.warehouse_lines: spasi tepi diabaikan, huruf besar dan kecil dibedakan.
begin;

create function public.list_unmatched_skus(
  p_store_id uuid default null, p_reason text default null, p_offset integer default 0
)
returns table (
  product_id uuid, product_name text, source_status text, image_url text,
  store_name text, platform public.marketplace_platform,
  variants jsonb, total_variants bigint
)
language sql stable security invoker set search_path = '' as $$
  with master as materialized (
    select m.sku, lower(regexp_replace(m.sku, '[^[:alnum:]]', '', 'g')) as plain
    from public.master_products m
  ),
  similar_sku as materialized (
    select plain, min(sku) as sku from master where plain <> '' group by plain
  ),
  listed as materialized (
    select p.id, v.position, v.item, nullif(btrim(v.item->>'sku'), '') as sku
    from public.marketplace_catalog_products p
    cross join lateral jsonb_array_elements(p.variants) with ordinality as v(item, position)
    where p_store_id is null or p.store_id = p_store_id
  ),
  unmatched as (
    select l.id, l.position, l.item, l.sku, s.sku as suggested,
      case when l.sku is null then 'empty' when s.sku is not null then 'similar' else 'unknown' end as reason
    from listed l
    left join master m on m.sku = l.sku
    left join similar_sku s on s.plain = lower(regexp_replace(l.sku, '[^[:alnum:]]', '', 'g'))
    where m.sku is null
  ),
  grouped as (
    select u.id, count(*) as quantity,
      jsonb_agg(jsonb_build_object(
        'id', u.item->>'id', 'name', u.item->>'name', 'sku', u.sku,
        'reason', u.reason, 'suggestedSku', u.suggested
      ) order by u.position) as variants
    from unmatched u
    where p_reason is null or u.reason = p_reason
    group by u.id
  )
  select p.id, p.display_name, p.source_status, p.images[1], s.display_name, s.platform,
    g.variants, (sum(g.quantity) over ())::bigint
  from grouped g
  join public.marketplace_catalog_products p on p.id = g.id
  join public.marketplace_stores s on s.id = p.store_id
  order by s.platform, s.display_name, s.id, p.display_name, p.id
  limit 21 offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.list_unmatched_skus(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_unmatched_skus(uuid, text, integer) to authenticated;

commit;
