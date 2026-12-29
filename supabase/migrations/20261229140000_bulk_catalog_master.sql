begin;

create function public.convert_catalog_to_master(
  p_store_id uuid, p_product_ids uuid[], p_process_in_warehouse boolean
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_result jsonb;
begin
  if coalesce(cardinality(p_product_ids), 0) not between 1 and 50 then
    raise check_violation using message = 'Invalid product selection';
  end if;
  if (select count(*) from public.marketplace_catalog_products
      where store_id = p_store_id and id = any(p_product_ids)) <> cardinality(p_product_ids) then
    raise insufficient_privilege using message = 'Catalog selection unavailable';
  end if;

  with variants as materialized (
    select btrim(v.item->>'sku') as sku, p.id, v.position,
      left(concat_ws(' · ', p.display_name, nullif(btrim(v.item->>'name'), '')), 500) as name,
      case when v.item->>'imageUrl' ~ '^https://[^/@[:space:]]+(/|$)' then v.item->>'imageUrl' end as image
    from public.marketplace_catalog_products p
    cross join lateral jsonb_array_elements(p.variants) with ordinality v(item, position)
    where p.store_id = p_store_id and p.id = any(p_product_ids)
  ), inserted as (
    insert into public.master_products (sku, display_name, image_url, process_in_warehouse)
    select distinct on (lower(sku)) sku, name, image, p_process_in_warehouse
    from variants where char_length(sku) between 1 and 500 and btrim(name) <> ''
    order by lower(sku), id, position
    on conflict (lower(sku)) do nothing
    returning sku
  )
  select jsonb_build_object('created', (select count(*) from inserted),
    'skipped', (select count(*) from variants) - (select count(*) from inserted))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.convert_catalog_to_master(uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.convert_catalog_to_master(uuid, uuid[], boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
