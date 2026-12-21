-- Tab Perlu Dikirim: Perlu Diproses (belum atur pengiriman), Telah Diproses (sudah atur pengiriman,
-- belum dipacking), dan Sudah Dipacking (ADR-014).
begin;

-- Shopee PROCESSED dan TikTok AWAITING_COLLECTION/PARTIALLY_SHIPPING berarti pengiriman sudah diatur.
create or replace function wms_private.order_status_group(
  p_platform public.marketplace_platform,
  p_status text,
  p_packed boolean
)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_platform = 'shopee' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'READY_TO_SHIP' then case when p_packed then 'packed' else 'ready' end
      when 'PROCESSED' then case when p_packed then 'packed' else 'arranged' end
      when 'RETRY_SHIP' then 'failed'
      when 'SHIPPED' then 'shipped'
      when 'TO_CONFIRM_RECEIVE' then 'shipped'
      when 'COMPLETED' then 'completed'
      when 'IN_CANCEL' then 'cancelled'
      when 'CANCELLED' then 'cancelled'
      when 'TO_RETURN' then 'returned'
      else 'other'
    end
    when p_platform = 'tiktok' then case upper(p_status)
      when 'UNPAID' then 'unpaid'
      when 'ON_HOLD' then 'unpaid'
      when 'AWAITING_SHIPMENT' then case when p_packed then 'packed' else 'ready' end
      when 'PARTIALLY_SHIPPING' then case when p_packed then 'packed' else 'arranged' end
      when 'AWAITING_COLLECTION' then case when p_packed then 'packed' else 'arranged' end
      when 'IN_TRANSIT' then 'shipped'
      when 'DELIVERED' then 'completed'
      when 'COMPLETED' then 'completed'
      when 'CANCELLED' then 'cancelled'
      else 'other'
    end
    else 'other'
  end;
$$;

-- p_processed: pending (ready), done (arranged), packed (packed).
create or replace function public.get_order_list(
  p_tab text default 'all',
  p_processed text default 'all',
  p_platform text default 'all',
  p_store_id uuid default null,
  p_search text default null,
  p_warehouse_only boolean default false,
  p_sort text default 'newest',
  p_offset integer default 0
)
returns table (
  id uuid, external_order_id text, ordered_at timestamptz, source_status text, items jsonb,
  store_id uuid, store_name text, platform public.marketplace_platform,
  status_group text, packed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select f.*
  from wms_private.order_feed_filtered(p_platform, p_store_id, p_search, coalesce(p_warehouse_only, false)) f
  where case coalesce(p_tab, 'all')
      when 'all' then true
      when 'to_ship' then case coalesce(p_processed, 'all')
        when 'pending' then f.status_group = 'ready'
        when 'done' then f.status_group = 'arranged'
        when 'packed' then f.status_group = 'packed'
        else f.status_group in ('ready', 'arranged', 'packed')
      end
      else f.status_group = p_tab
    end
  order by
    case when p_sort = 'oldest' then f.ordered_at end asc,
    case when p_sort = 'oldest' then f.id end asc,
    f.ordered_at desc, f.id desc
  limit 21 offset greatest(coalesce(p_offset, 0), 0);
$$;

commit;
