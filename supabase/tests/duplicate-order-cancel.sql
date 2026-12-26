-- Pembeli salah klik: isi, waktu, dan toko sama. Pembatalan satu pesanan tidak boleh memengaruhi yang lain.
begin;

insert into auth.users (id, email) values ('db000000-0000-4000-8000-000000000001', 'dup-admin@fixture.invalid');
update public.profiles set role = 'warehouse_admin' where id = 'db000000-0000-4000-8000-000000000001';
insert into public.marketplace_stores (id, platform, external_shop_id, display_name) values
  ('db000000-0000-4000-8000-0000000000a1', 'tiktok', 'dup-a', 'Toko A');
insert into public.master_products (sku, display_name, process_in_warehouse) values ('DUP-A', 'Kemeja', true);

-- s1 dan s2 dibeli bersamaan dengan paket berbeda. g1 dan g2 digabung TikTok Shop dalam satu paket.
insert into public.orders (id, store_id, external_order_id, ordered_at, source_status, source_updated_at, items, packages)
select ('db000000-0000-4000-8000-0000000000' || v.id)::uuid, 'db000000-0000-4000-8000-0000000000a1', 'dup-' || v.name,
  now() - interval '1 hour', 'AWAITING_COLLECTION', now(), '[{"sku":"DUP-A","product":"Kemeja","quantity":1}]',
  jsonb_build_array(jsonb_build_object('id', v.package, 'trackingNumber', 'RESI' || v.package))
from (values ('b1', 's1', 'DUPS1'), ('b2', 's2', 'DUPS2'), ('b3', 'g1', 'DUPG'), ('b4', 'g2', 'DUPG')) as v(id, name, package);

set local role authenticated;
set local request.jwt.claim.sub = 'db000000-0000-4000-8000-000000000001';
select public.mark_label_printed('db000000-0000-4000-8000-0000000000b1', 'DUPS1');
select public.mark_label_printed('db000000-0000-4000-8000-0000000000b3', 'DUPG');
select public.record_stock_movement('DUP-A', 'receipt', 3, null);
do $$
begin
  if exists (
    select 1 from public.get_packing_queue() where external_order_id in ('dup-s1', 'dup-s2') and combined_orders <> '[]'
  ) then
    raise exception 'Orders with different packages were combined';
  end if;
  if not (select ready from public.get_packing_queue() where external_order_id = 'dup-s1')
    or (select count(*) from public.find_packing_package('RESIDUPS1')) <> 1 then
    raise exception 'A similar order holds back a separate package';
  end if;
  -- Stok hanya cukup untuk satu dari dua pesanan di paket gabungan, jadi paketnya menunggu.
  if (select ready from public.get_packing_queue() where external_order_id = 'dup-g1') then
    raise exception 'Combined package is ready too early';
  end if;
end;
$$;

reset role;
update public.orders set source_status = 'CANCELLED' where external_order_id in ('dup-s2', 'dup-g2');
set local role authenticated;
do $$
begin
  if (select array_agg(external_order_id || ':' || ready || ':' || combined_orders::text order by external_order_id)
      from public.get_packing_queue() where external_order_id like 'dup-%')
    is distinct from array['dup-g1:true:[]', 'dup-s1:true:[]'] then
    raise exception 'Cancelling one order changed the other';
  end if;
  if (select array_agg(external_order_id || ':' || state order by external_order_id) from public.find_packing_package('RESIDUPG'))
    is distinct from array['dup-g1:waiting', 'dup-g2:cancelled'] then
    raise exception 'Scan mixes up the cancelled order';
  end if;
  if (select array_agg(external_order_id || ':' || status_group order by external_order_id)
      from public.get_order_list('all') where external_order_id like 'dup-%')
    is distinct from array['dup-g1:arranged', 'dup-g2:cancelled', 'dup-s1:arranged', 'dup-s2:cancelled'] then
    raise exception 'Order list cancelled the wrong order';
  end if;
  perform public.pack_order('db000000-0000-4000-8000-0000000000b3');
  begin
    perform public.pack_order('db000000-0000-4000-8000-0000000000b4');
    raise exception 'A cancelled order was packed';
  exception when check_violation then null;
  end;
end;
$$;

rollback;
