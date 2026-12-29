begin;

create or replace function public.get_seller_catalog(p_view text default 'open', p_offset integer default 0)
returns table (
  product_id uuid, product_name text, image_url text, store_id uuid, store_name text,
  platform public.marketplace_platform, variants jsonb, total_variants bigint
)
language sql stable security definer set search_path = '' as $$
  with listed as materialized (
    select c.id, c.store_id, v.position, v.item, nullif(btrim(v.item->>'sku'), '') as sku
    from public.marketplace_catalog_products c
    join public.store_sellers ss on ss.store_id = c.store_id and ss.seller_id = (select auth.uid())
    cross join lateral jsonb_array_elements(c.variants) with ordinality as v(item, position)
    where wms_private.is_seller()
  ),
  similar_sku as materialized (
    select lower(regexp_replace(m.sku, '[^[:alnum:]]', '', 'g')) as plain, min(m.sku) as sku
    from public.master_products m where m.seller_store_id is null and m.process_in_warehouse
    group by 1
  ),
  stated as (
    select l.*, s.sku as suggested, b.id as proposal_id, b.review_note, b.components,
      m.supplied_by_seller is true as master_seller,
      m.seller_store_id is not null and m.process_in_warehouse as own_bundle,
      case
        when l.sku is null then 'empty'
        when m.supplied_by_seller then 'own'
        when m.process_in_warehouse then 'warehouse'
        when m.sku is not null then 'inactive'
        when b.status = 'pending' then 'proposed'
        when o.sku is not null then 'own'
        when b.status = 'rejected' then 'rejected'
        when s.sku is not null then 'similar'
        else 'unknown'
      end as state
    from listed l
    left join public.master_products m on lower(m.sku) = lower(l.sku)
      and (m.seller_store_id is null or m.seller_store_id = l.store_id)
    left join public.seller_products o on o.store_id = l.store_id and o.sku = l.sku
    left join similar_sku s on s.plain <> '' and s.plain = lower(regexp_replace(l.sku, '[^[:alnum:]]', '', 'g'))
    left join lateral (
      select * from public.bundle_proposals x
      where x.store_id = l.store_id and x.sku = l.sku
      order by (x.status = 'pending') desc, x.proposed_at desc limit 1
    ) b on true
  ),
  grouped as (
    select t.id, count(*) as quantity,
      jsonb_agg(jsonb_build_object(
        'id', t.item->>'id', 'name', t.item->>'name', 'sku', t.sku, 'state', t.state,
        'suggestedSku', case when t.state = 'similar' then t.suggested end,
        'masterSeller', t.master_seller, 'ownBundle', t.own_bundle, 'proposalId', case when t.state = 'proposed' then t.proposal_id end,
        'reviewNote', case when t.state in ('rejected', 'warehouse') then t.review_note end,
        'components', case when t.components is not null then wms_private.proposal_components(t.components) end
      ) order by t.position) as variants
    from stated t
    where case p_view
      when 'open' then t.state in ('empty', 'similar', 'unknown', 'rejected')
      when 'own' then t.state = 'own'
      when 'proposed' then t.state = 'proposed'
      else true end
    group by t.id
  )
  select c.id, c.display_name, c.images[1], s.id, s.display_name, s.platform,
    g.variants, (sum(g.quantity) over ())::bigint
  from grouped g
  join public.marketplace_catalog_products c on c.id = g.id
  join public.marketplace_stores s on s.id = c.store_id
  order by s.platform, s.display_name, s.id, c.display_name, c.id
  limit 21 offset greatest(coalesce(p_offset, 0), 0);
$$;

commit;
