import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { getSupabaseClient } from '@/lib/supabase/client';

const variantSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string().nullable(),
    sku: z.string().nullable(),
    imageUrl: z.string().nullable(),
    price: z.string().nullable(),
    currency: z.string().nullable(),
    stock: z.number().int().nullable(),
  }),
);

export type CatalogVariant = z.infer<typeof variantSchema>[number];
export const parseCatalogVariants = (variants: unknown) =>
  variantSchema.parse(variants);
export const catalogDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
export const catalogNumber = new Intl.NumberFormat('id-ID');

export function useCatalogStores() {
  return useQuery({
    queryKey: ['catalog-stores'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .from('marketplace_stores')
        .select('id, display_name, platform')
        .order('platform')
        .order('display_name')
        .order('id')
        .abortSignal(signal);
      if (error) throw error;
      return data.filter((store) => store.platform !== 'manual');
    },
  });
}

export function useCatalogSync(
  storeId: string | undefined,
  onQueued?: () => void,
) {
  const queryClient = useQueryClient();
  const statusKey = ['catalog-sync', storeId];
  const status = useQuery({
    queryKey: statusKey,
    enabled: Boolean(storeId),
    async queryFn({ signal }) {
      if (!storeId) throw new Error('Marketplace store is missing.');
      const { data, error } = await getSupabaseClient()
        .rpc('catalog_sync_status', { p_store_id: storeId })
        .abortSignal(signal)
        .single();
      if (error) throw error;
      return data;
    },
    refetchInterval: ({ state }) => (state.data?.pending ? 4_000 : 15_000),
  });

  const lastSyncedAt = status.data?.last_synced_at;
  useEffect(() => {
    if (!lastSyncedAt) return;
    void queryClient.invalidateQueries({ queryKey: ['catalog', storeId] });
    void queryClient.invalidateQueries({ queryKey: ['catalog-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['catalog-stores'] });
    void queryClient.invalidateQueries({
      queryKey: ['marketplace-store-details'],
    });
  }, [lastSyncedAt, queryClient, storeId]);

  const sync = useMutation({
    async mutationFn(productIds?: string[]) {
      if (!storeId) throw new Error('Marketplace store is missing.');
      const { data, error } = await getSupabaseClient().rpc(
        'request_catalog_sync',
        {
          p_store_id: storeId,
          p_product_ids: productIds,
        },
      );
      if (error) throw error;
      return data;
    },
    async onSuccess(queued) {
      onQueued?.();
      toast.success(
        queued > 0
          ? 'Sinkronisasi masuk antrean.'
          : 'Sinkronisasi sudah ada dalam antrean.',
      );
      await queryClient.invalidateQueries({ queryKey: statusKey });
    },
    onError() {
      toast.error('Sinkronisasi gagal dijadwalkan. Coba lagi.');
    },
  });
  return { status, sync };
}
