import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { getSupabaseClient } from '@/lib/supabase/client';

export const catalogPageSize = 20;
export type CatalogView = 'open' | 'proposed' | 'own' | 'all';

const variantsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string().nullable(),
    sku: z.string().nullable(),
    state: z.enum([
      'empty',
      'similar',
      'unknown',
      'rejected',
      'proposed',
      'own',
      'warehouse',
      'inactive',
    ]),
    suggestedSku: z.string().nullable(),
    masterSeller: z.boolean().optional(),
    ownBundle: z.boolean().nullable(),
    proposalId: z.string().nullable(),
    reviewNote: z.string().nullable(),
    components: z
      .array(
        z.object({
          sku: z.string().nullable(),
          name: z.string(),
          quantity: z.number().int(),
        }),
      )
      .nullable(),
  }),
);
export type CatalogVariant = z.infer<typeof variantsSchema>[number];

/** Varian yang boleh ditentukan seller. Varian tanpa SKU harus diisi dulu di marketplace. */
export function canDecide(variant: CatalogVariant) {
  return ['similar', 'unknown', 'rejected'].includes(variant.state);
}

export function useSellerCatalog(view: CatalogView, page: number) {
  return useQuery({
    queryKey: ['seller-catalog', view, page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_seller_catalog', {
          p_view: view,
          p_offset: page * catalogPageSize,
        })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the seller catalog.');
      return data.map((product) => ({
        ...product,
        variants: variantsSchema.parse(product.variants),
      }));
    },
    // Katalog dan keputusan Owner bisa berubah di luar halaman ini.
    staleTime: 0,
  });
}
export type CatalogProduct = NonNullable<
  ReturnType<typeof useSellerCatalog>['data']
>[number];

type Change =
  | { kind: 'mark'; storeId: string; skus: string[]; own: boolean }
  | {
      kind: 'propose';
      storeId: string;
      sku: string;
      components: { sku?: string; name?: string; quantity: number }[];
    }
  | { kind: 'withdraw'; proposalId: string };

function changeError(message: string) {
  if (message.includes('already used'))
    return 'SKU ini sudah dipakai produk lain di WMS. Ganti SKU paketnya di marketplace, lalu tunggu katalog disinkronkan.';
  if (message.includes('needs a warehouse'))
    return 'Paket harus berisi minimal satu barang gudang. Kalau semuanya milik Anda, pilih Produk saya sendiri.';
  if (message.includes('Warehouse product'))
    return 'Salah satu barang gudang tidak tersedia lagi. Pilih barang lain.';
  if (message.includes('not valid'))
    return 'Isi paket tidak sesuai. Pastikan tidak ada barang yang ditulis dua kali.';
  if (message.includes('not found') || message.includes('No product'))
    return 'Data produk sudah berubah. Muat ulang halaman, lalu coba lagi.';
  if (message.includes('access'))
    return 'Toko ini tidak lagi terhubung ke akun Anda.';
  return 'Perubahan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

export function useCatalogChange(onSaved?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    async mutationFn(change: Change) {
      const db = getSupabaseClient();
      const { error } =
        change.kind === 'mark'
          ? await db.rpc('set_seller_products', {
              p_store_id: change.storeId,
              p_skus: change.skus,
              p_own: change.own,
            })
          : change.kind === 'propose'
            ? await db.rpc('propose_bundle', {
                p_store_id: change.storeId,
                p_sku: change.sku,
                p_components: change.components,
              })
            : await db.rpc('withdraw_bundle_proposal', {
                p_id: change.proposalId,
              });
      if (error) throw new Error(changeError(error.message));
    },
    async onSuccess(_, change) {
      await Promise.all(
        ['seller-catalog', 'seller-goods', 'unmatched-skus'].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast.success(
        change.kind === 'propose'
          ? 'Usulan isi paket dikirim ke gudang.'
          : change.kind === 'withdraw'
            ? 'Usulan dibatalkan.'
            : change.own
              ? 'Ditandai sebagai produk seller.'
              : 'Tanda produk seller dihapus.',
      );
      onSaved?.();
    },
  });
}
