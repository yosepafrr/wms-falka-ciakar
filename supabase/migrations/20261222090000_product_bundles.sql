-- WMS-003: BOM paket. Satu SKU paket dipecah ke komponen fisik untuk cadangan, packing, dan produksi (ADR-015).
begin;

create table public.product_components (
  bundle_sku text not null references public.master_products (sku),
  component_sku text not null references public.master_products (sku),
  quantity integer not null check (quantity between 1 and 100),
  primary key (bundle_sku, component_sku),
  check (bundle_sku <> component_sku)
);

create index product_components_component_sku_idx on public.product_components (component_sku);

alter table public.product_components enable row level security;
revoke all on public.product_components from public, anon, authenticated;
grant select on public.product_components to authenticated;

create policy owners_read_product_components on public.product_components
  for select to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')));

create function wms_private.has_management_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and role in ('owner', 'super_admin')
  );
$$;

create function wms_private.is_bundle(p_sku text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.product_components where bundle_sku = p_sku);
$$;

-- p_components: [{"sku": "...", "quantity": 1}]. Daftar kosong mengubah paket kembali menjadi SKU biasa.
create function public.set_product_components(p_bundle_sku text, p_components jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_management_access() then
    raise insufficient_privilege using message = 'Product management access is required';
  end if;
  if p_components is null or jsonb_typeof(p_components) <> 'array' or jsonb_array_length(p_components) > 20 then
    raise check_violation using message = 'Component list is not valid';
  end if;
  -- Perubahan BOM diserialkan agar dua penyimpanan bersamaan tidak membentuk paket bertingkat.
  perform pg_advisory_xact_lock(840271, 2);
  if not exists (select 1 from public.master_products where sku = p_bundle_sku) then
    raise no_data_found using message = 'Bundle product was not found';
  end if;
  if jsonb_array_length(p_components) > 0 and exists (
    select 1 from public.product_components where component_sku = p_bundle_sku
  ) then
    raise check_violation using message = 'A component cannot become a bundle';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_components) as c(sku text, quantity integer)
    where c.sku = p_bundle_sku or wms_private.is_bundle(c.sku)
  ) then
    raise check_violation using message = 'A bundle cannot contain another bundle';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_components) as c(sku text, quantity integer)
    left join public.master_products m on m.sku = c.sku
    where m.sku is null
  ) then
    raise no_data_found using message = 'Component product was not found';
  end if;

  delete from public.product_components where bundle_sku = p_bundle_sku;
  insert into public.product_components (bundle_sku, component_sku, quantity)
    select p_bundle_sku, c.sku, c.quantity
    from jsonb_to_recordset(p_components) as c(sku text, quantity integer);
  -- Komponen adalah barang yang dipotong, dijahit, dan disimpan gudang.
  update public.master_products set process_in_warehouse = true
    where not process_in_warehouse
      and sku in (select component_sku from public.product_components where bundle_sku = p_bundle_sku);
end;
$$;

create function wms_private.keep_component_active()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.product_components where component_sku = new.sku) then
    raise check_violation using message = 'Product is used as a bundle component';
  end if;
  return new;
end;
$$;

create trigger keep_component_active
  before update of process_in_warehouse on public.master_products
  for each row when (old.process_in_warehouse and not new.process_in_warehouse)
  execute function wms_private.keep_component_active();

-- Baris pesanan dengan SKU yang diproses gudang. SKU paket dipecah ke komponennya, lalu digabung per SKU fisik.
create or replace function wms_private.warehouse_lines(p_items jsonb)
returns table (sku text, quantity integer, product text, variant text, image_url text)
language sql stable security definer set search_path = '' as $$
  select p.sku,
    sum((item->>'quantity')::integer * coalesce(c.quantity, 1))::integer,
    min(p.display_name),
    -- Varian pada baris pesanan milik paketnya, bukan milik komponen.
    min(nullif(btrim(item->>'variant'), '')) filter (where c.component_sku is null),
    coalesce(min(p.image_url), min(nullif(item->>'imageUrl', '')))
  from jsonb_array_elements(p_items) as lines(item)
  join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  left join public.product_components c on c.bundle_sku = m.sku
  join public.master_products p on p.sku = coalesce(c.component_sku, m.sku)
  where item->>'quantity' ~ '^[1-9][0-9]{0,6}$'
  group by p.sku;
$$;

-- Paket tidak punya stok sendiri. Paket hanya tampil bila masih ada saldo lama yang perlu dikeluarkan.
create or replace function public.get_stock_levels(p_search text default null, p_offset integer default 0)
returns table (
  sku text, display_name text, image_url text,
  on_hand integer, reserved integer, available integer, updated_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  )
  select m.sku, m.display_name, m.image_url,
    v.rak, coalesce(r.quantity, 0),
    v.rak + v.finishing - coalesce(r.quantity, 0),
    l.updated_at
  from public.master_products m
  join wms_private.pipeline_levels() v on v.sku = m.sku
  left join public.stock_levels l on l.sku = m.sku
  left join reserved r on r.sku = m.sku
  where wms_private.has_warehouse_access()
    and (
      (m.process_in_warehouse and not wms_private.is_bundle(m.sku))
      or v.rak > 0 or coalesce(r.quantity, 0) > 0
    )
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

-- Stok tersedia paket = jumlah paket lengkap yang bisa disusun dari komponen yang tersedia.
create or replace function public.get_seller_stock(p_search text default null, p_offset integer default 0)
returns table (sku text, display_name text, image_url text, available integer)
language sql stable security definer set search_path = '' as $$
  with reserved as (
    select r.sku, sum(r.quantity)::integer as quantity from wms_private.reserved_lines() r group by r.sku
  ),
  free as (
    select v.sku, v.rak + v.finishing - coalesce(r.quantity, 0) as available
    from wms_private.pipeline_levels() v
    left join reserved r on r.sku = v.sku
  )
  select m.sku, m.display_name, m.image_url,
    coalesce(
      (select min(floor(cf.available::numeric / c.quantity))::integer
        from public.product_components c join free cf on cf.sku = c.component_sku
        where c.bundle_sku = m.sku),
      f.available
    )
  from public.master_products m
  join free f on f.sku = m.sku
  where (wms_private.is_seller() or wms_private.has_warehouse_access())
    and m.process_in_warehouse
    and (
      nullif(btrim(p_search), '') is null
      or strpos(lower(m.sku), lower(btrim(p_search))) > 0
      or strpos(lower(m.display_name), lower(btrim(p_search))) > 0
    )
  order by m.display_name, m.sku
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

-- Barang masuk dan hasil potong dicatat pada komponen, bukan pada SKU paket.
create function wms_private.reject_bundle_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if wms_private.is_bundle(new.sku) then
    raise check_violation using message = 'Bundle stock is tracked by component';
  end if;
  return new;
end;
$$;

create trigger reject_bundle_receipt
  before insert on public.stock_movements
  for each row when (new.kind = 'receipt') execute function wms_private.reject_bundle_stock();
create trigger reject_bundle_cut
  before insert on public.production_movements
  for each row when (new.from_stage is null) execute function wms_private.reject_bundle_stock();

revoke all on function
  wms_private.has_management_access(),
  wms_private.is_bundle(text),
  wms_private.keep_component_active(),
  wms_private.reject_bundle_stock(),
  public.set_product_components(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.set_product_components(text, jsonb) to authenticated;

commit;
