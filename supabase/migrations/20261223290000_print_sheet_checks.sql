-- WMS-037: centang barang di layar, dipakai bersama semua perangkat gudang.
begin;

create table public.print_sheet_checks (
  sheet_id bigint not null references public.print_sheets (id) on delete cascade,
  sku text not null references public.master_products (sku),
  checked_by uuid not null references auth.users (id),
  checked_at timestamptz not null default now(),
  primary key (sheet_id, sku)
);
alter table public.print_sheet_checks enable row level security;
revoke all on public.print_sheet_checks from public, anon, authenticated;

create function public.get_print_sheet_checks(p_sheet_id bigint)
returns table (sku text, checked_at timestamptz, checked_by_name text)
language sql stable security definer set search_path = '' as $$
  select c.sku, c.checked_at, p.display_name
  from public.print_sheet_checks c left join public.profiles p on p.id = c.checked_by
  where c.sheet_id = p_sheet_id and wms_private.has_warehouse_access();
$$;

-- Centang hanya penanda. Stok dan produksi tetap dicatat lewat aksinya sendiri.
create function public.set_print_sheet_check(p_sheet_id bigint, p_sku text, p_checked boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not wms_private.has_warehouse_access() then
    raise insufficient_privilege using message = 'Warehouse access is required';
  end if;
  perform 1 from public.print_sheets s
  where s.id = p_sheet_id and s.cancelled_at is null and exists (
    select 1 from jsonb_array_elements(s.rows) as r(value)
    where (s.kind = 'cutting' and r.value->>'sku' = p_sku)
      or (s.kind = 'picking' and r.value->'items' @> jsonb_build_array(jsonb_build_object('sku', p_sku)))
  )
  for share of s;
  if not found then
    raise no_data_found using message = 'Active print sheet was not found';
  end if;
  if p_checked then
    insert into public.print_sheet_checks (sheet_id, sku, checked_by) values (p_sheet_id, p_sku, (select auth.uid()))
    on conflict do nothing;
  else
    delete from public.print_sheet_checks c where c.sheet_id = p_sheet_id and c.sku = p_sku;
  end if;
end;
$$;

revoke all on function public.get_print_sheet_checks(bigint), public.set_print_sheet_check(bigint, text, boolean)
  from public, anon, authenticated;
grant execute on function public.get_print_sheet_checks(bigint), public.set_print_sheet_check(bigint, text, boolean) to authenticated;

commit;
