begin;

create type public.profile_role as enum ('warehouse_admin', 'owner');

alter table public.profiles
  add column role public.profile_role not null default 'warehouse_admin';

create table public.master_products (
  sku text primary key check (sku = btrim(sku) and char_length(sku) between 1 and 500),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 500),
  image_url text check (image_url is null or image_url ~ '^https://[^/@[:space:]]+(/|$)'),
  process_in_warehouse boolean not null default false
);

create table public.marketplace_products (
  store_id uuid not null references public.marketplace_stores (id) on delete cascade,
  sku text not null check (sku = btrim(sku) and char_length(sku) between 1 and 500),
  display_name text not null,
  variant_name text,
  image_url text,
  observed_at timestamptz not null,
  primary key (store_id, sku)
);

alter table public.master_products enable row level security;
alter table public.marketplace_products enable row level security;

revoke all on public.master_products, public.marketplace_products from public, anon, authenticated;
grant select, insert, update on public.master_products to authenticated;
grant select on public.marketplace_products to authenticated;

create policy owners_manage_master_products on public.master_products
  for all to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'owner'))
  with check (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'owner'));

create policy owners_read_marketplace_products on public.marketplace_products
  for select to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'owner'));

create function wms_private.record_marketplace_products(p_store uuid, p_items jsonb, p_observed_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  insert into public.marketplace_products (store_id, sku, display_name, variant_name, image_url, observed_at)
    select distinct on (btrim(item->>'sku'))
      p_store, btrim(item->>'sku'), item->>'product', item->>'variant', item->>'imageUrl', p_observed_at
    from jsonb_array_elements(p_items) with ordinality as items(item, line_number)
    where char_length(btrim(item->>'sku')) between 1 and 500 and nullif(btrim(item->>'product'), '') is not null
    order by btrim(item->>'sku'), (nullif(item->>'imageUrl', '') is null), line_number
  on conflict (store_id, sku) do update set
    display_name = excluded.display_name,
    variant_name = excluded.variant_name,
    image_url = coalesce(excluded.image_url, marketplace_products.image_url),
    observed_at = excluded.observed_at
  where marketplace_products.observed_at <= excluded.observed_at;
$$;

create function wms_private.record_marketplace_products_from_order()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform wms_private.record_marketplace_products(new.store_id, new.items, new.synced_at);
  return new;
end;
$$;

revoke all on function wms_private.record_marketplace_products(uuid, jsonb, timestamptz),
  wms_private.record_marketplace_products_from_order() from public, anon, authenticated;

lock table public.orders in share row exclusive mode;

do $$
declare
  existing_order record;
begin
  for existing_order in select store_id, items, synced_at from public.orders order by synced_at loop
    perform wms_private.record_marketplace_products(existing_order.store_id, existing_order.items, existing_order.synced_at);
  end loop;
end;
$$;

create trigger record_marketplace_products_from_order
  after insert or update of items on public.orders
  for each row execute function wms_private.record_marketplace_products_from_order();

create function public.get_warehouse_orders(
  p_before_ordered_at timestamptz default null,
  p_before_id uuid default null
)
returns table (id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb, store_name text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.external_order_id, o.ordered_at, o.source_status, eligible.items, s.display_name
  from public.orders o
  join public.marketplace_stores s on s.id = o.store_id
  cross join lateral (
    select jsonb_agg(item order by line_number) as items
    from jsonb_array_elements(o.items) with ordinality as lines(item, line_number)
    join public.master_products m on m.sku = btrim(item->>'sku') and m.process_in_warehouse
  ) eligible
  where exists (select 1 from public.profiles where id = (select auth.uid()))
    and eligible.items is not null
    and (p_before_ordered_at is null or (o.ordered_at, o.id) < (p_before_ordered_at, p_before_id))
  order by o.ordered_at desc, o.id desc
  limit 21;
$$;

revoke all on function public.get_warehouse_orders(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.get_warehouse_orders(timestamptz, uuid) to authenticated;

commit;
