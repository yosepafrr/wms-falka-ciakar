-- Pulihkan otorisasi toko sebelum menghapus kolom yang dipakai migrasi logo.
create or replace function public.connect_marketplace_stores(
  p_platform public.marketplace_platform, p_external_account_id text,
  p_encrypted_tokens text, p_shops jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  authorization_id uuid;
begin
  insert into wms_private.marketplace_authorizations (platform, external_account_id, encrypted_tokens)
    values (p_platform, p_external_account_id, p_encrypted_tokens)
    on conflict (platform, external_account_id) do update set encrypted_tokens = excluded.encrypted_tokens
    returning id into authorization_id;

  with incoming as (
    select * from jsonb_to_recordset(p_shops)
      as shop(external_shop_id text, display_name text, shop_cipher text)
  ), connected as (
    insert into public.marketplace_stores (platform, external_shop_id, display_name)
      select p_platform, external_shop_id, display_name from incoming
      on conflict (platform, external_shop_id) do update set display_name = excluded.display_name
      returning id, external_shop_id
  )
  insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher)
    select connected.id, authorization_id, incoming.shop_cipher
    from connected join incoming using (external_shop_id)
    on conflict (store_id) do update
      set authorization_id = excluded.authorization_id, shop_cipher = excluded.shop_cipher;
end;
$$;

drop function public.get_shopee_logo_connection(uuid);
drop function public.set_marketplace_store_logo(uuid, public.marketplace_platform, text);

alter table public.marketplace_stores drop column logo_url;
