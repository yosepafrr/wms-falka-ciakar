begin;

-- Satu transaksi untuk seluruh pilihan. RLS dan proteksi relasi master tetap berlaku.
create function public.delete_master_products(p_skus text[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  deleted integer;
begin
  if coalesce(cardinality(p_skus), 0) not between 1 and 50 then
    raise check_violation using message = 'Invalid SKU selection';
  end if;
  delete from public.master_products where sku = any(p_skus);
  get diagnostics deleted = row_count;
  if deleted <> cardinality(p_skus) then
    raise no_data_found using message = 'Master selection unavailable';
  end if;
  return deleted;
end;
$$;
revoke all on function public.delete_master_products(text[]) from public, anon, authenticated;
grant execute on function public.delete_master_products(text[]) to authenticated;
notify pgrst, 'reload schema';
commit;
