begin;

create function public.import_master_products(p_rows jsonb, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  inserted integer;
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Product management access is required';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 1000 then
    raise check_violation using message = 'Invalid master import size';
  end if;
  with entries as (
    select r->>'sku' as sku, r->>'name' as name, r->>'category' as category, ord,
      count(*) over (partition by lower(btrim(r->>'sku'))) as duplicates
    from jsonb_array_elements(p_rows) with ordinality as x(r, ord)
  )
  select jsonb_agg(jsonb_build_object('sku', coalesce(e.sku, ''), 'issue', case
    when e.sku is null or e.sku <> btrim(e.sku) or char_length(e.sku) not between 1 and 500 then 'SKU tidak valid'
    when e.name is null or char_length(btrim(e.name)) not between 1 and 500 then 'Nama produk tidak valid'
    when e.category is null or e.category not in ('Diproses gudang', 'Barang seller', 'Nonaktif') then 'Kategori tidak valid'
    when e.duplicates > 1 then 'SKU berulang di file'
    when m.sku is not null then 'SKU sudah terdaftar'
  end) order by e.ord) into result
  from entries e left join public.master_products m on lower(m.sku) = lower(e.sku);

  if p_apply then
    if exists (select 1 from jsonb_array_elements(result) r where r->>'issue' is not null) then
      raise check_violation using message = 'Master selection changed since preview';
    end if;
    insert into public.master_products (sku, display_name, process_in_warehouse, supplied_by_seller)
    select r->>'sku', btrim(r->>'name'), r->>'category' = 'Diproses gudang', r->>'category' = 'Barang seller'
    from jsonb_array_elements(p_rows) r
    order by lower(r->>'sku')
    on conflict (lower(sku)) do nothing;
    get diagnostics inserted = row_count;
    if inserted <> jsonb_array_length(p_rows) then
      raise unique_violation using message = 'Master SKU already exists';
    end if;
  end if;
  return result;
end;
$$;
revoke all on function public.import_master_products(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.import_master_products(jsonb, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
