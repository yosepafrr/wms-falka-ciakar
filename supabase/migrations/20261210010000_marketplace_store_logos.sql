alter table public.marketplace_stores
  add column logo_url text check (length(logo_url) <= 4096 and logo_url ~ '^https://');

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
      as shop(external_shop_id text, display_name text, shop_cipher text, logo_url text)
  ), connected as (
    insert into public.marketplace_stores (platform, external_shop_id, display_name, logo_url)
      select p_platform, external_shop_id, display_name, logo_url from incoming
      on conflict (platform, external_shop_id) do update set
        display_name = excluded.display_name,
        logo_url = coalesce(excluded.logo_url, marketplace_stores.logo_url)
      returning id, external_shop_id
  )
  insert into wms_private.marketplace_store_links (store_id, authorization_id, shop_cipher)
    select connected.id, authorization_id, incoming.shop_cipher
    from connected join incoming using (external_shop_id)
    on conflict (store_id) do update
      set authorization_id = excluded.authorization_id, shop_cipher = excluded.shop_cipher;
end;
$$;

create function public.get_shopee_logo_connection(p_store_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'shopId', s.external_shop_id, 'accountId', a.external_account_id,
    'encryptedTokens', a.encrypted_tokens
  )
  from public.marketplace_stores s
  join wms_private.marketplace_store_links l on l.store_id = s.id
  join wms_private.marketplace_authorizations a on a.id = l.authorization_id
  where s.id = p_store_id and s.platform = 'shopee';
$$;

create function public.set_marketplace_store_logo(
  p_store_id uuid, p_platform public.marketplace_platform, p_logo_url text
)
returns boolean language sql security definer set search_path = '' as $$
  with updated as (
    update public.marketplace_stores set logo_url = p_logo_url
    where id = p_store_id and platform = p_platform
    returning id
  )
  select exists (select 1 from updated);
$$;

revoke execute on function public.get_shopee_logo_connection(uuid),
  public.set_marketplace_store_logo(uuid, public.marketplace_platform, text)
  from public, anon, authenticated;

grant execute on function public.get_shopee_logo_connection(uuid),
  public.set_marketplace_store_logo(uuid, public.marketplace_platform, text)
  to service_role;
