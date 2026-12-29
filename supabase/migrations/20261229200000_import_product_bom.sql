begin;

-- Pratinjau dan penyimpanan memakai pemeriksaan yang sama. Paket lama tidak ditimpa.
create function public.import_product_bom(p_rows jsonb, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  row_data jsonb;
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Product management access is required';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 1000 then
    raise check_violation using message = 'Invalid BOM import size';
  end if;
  if p_apply then
    perform pg_advisory_xact_lock(840271, 2);
    perform 1 from public.master_products m
      where m.sku in (
        select r->>'sku' from jsonb_array_elements(p_rows) r
        union
        select c from jsonb_array_elements(p_rows) r cross join lateral jsonb_array_elements_text(r->'parts') c
      ) order by m.sku for update;
  end if;

  with entries as materialized (
    select r->>'sku' as sku, r->'parts' as parts, ord,
      count(*) over (partition by lower(r->>'sku')) as duplicates
    from jsonb_array_elements(p_rows) with ordinality as x(r, ord)
  ), checked as (
    select e.*, case
      when e.duplicates > 1 then 'SKU paket berulang'
      when m.sku is null then 'Paket belum terdaftar'
      when exists (select 1 from public.product_components where bundle_sku = m.sku) then 'BOM sudah ada'
      when not m.process_in_warehouse then 'Paket tidak diproses gudang'
      when exists (select 1 from public.product_components where component_sku = m.sku) then 'Paket dipakai sebagai komponen'
      when exists (select 1 from public.stock_levels where sku = m.sku and on_hand > 0)
        or exists (select 1 from public.production_levels where sku = m.sku and quantity > 0) then 'Paket masih memiliki stok atau produksi'
      when e.parts is null or jsonb_array_length(e.parts) not between 2 and 3 then 'Jumlah komponen tidak sesuai'
      when exists (
        select 1 from jsonb_array_elements_text(e.parts) c
        left join public.master_products part on part.sku = c
        where part.sku is null or not part.process_in_warehouse or c = e.sku
          or exists (select 1 from entries x where x.sku = c)
          or exists (select 1 from public.product_components where bundle_sku = c)
      ) then 'Komponen tidak tersedia atau berupa paket'
      when (select count(distinct c) from jsonb_array_elements_text(e.parts) c) <> jsonb_array_length(e.parts)
        then 'Komponen berulang'
    end as issue
    from entries e left join public.master_products m on m.sku = e.sku
  )
  select jsonb_agg(jsonb_build_object('sku', sku, 'issue', issue) order by ord) into result from checked;

  if p_apply then
    if exists (select 1 from jsonb_array_elements(result) r where r->>'issue' is not null) then
      raise check_violation using message = 'BOM import changed since preview';
    end if;
    for row_data in select * from jsonb_array_elements(p_rows) loop
      perform public.set_product_components(row_data->>'sku', (
        select jsonb_agg(jsonb_build_object('sku', c, 'quantity', 1))
        from jsonb_array_elements_text(row_data->'parts') c
      ));
    end loop;
  end if;
  return result;
end;
$$;
revoke all on function public.import_product_bom(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.import_product_bom(jsonb, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
