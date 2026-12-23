import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { getSupabaseClient } from '@/lib/supabase/client';

export const reasonSchema = z
  .string()
  .trim()
  .min(1, 'Alasan koreksi wajib diisi.')
  .max(500, 'Alasan maksimal 500 karakter.');

function correctionError(message: string) {
  if (message.includes('already packed'))
    return 'Pesanan sudah dipacking. Batalkan packing sebelum mengoreksi produk.';
  if (message.includes('no longer'))
    return 'Status pesanan sudah berubah dan tidak bisa dikoreksi lagi.';
  if (message.includes('Seller product'))
    return 'Barang seller ini tidak lagi tersedia. Cari ulang, atau ketik namanya.';
  if (message.includes('product was not found'))
    return 'SKU pengganti tidak ada di Produk Master.';
  if (message.includes('line was not found'))
    return 'Baris produk berubah di marketplace. Tutup panel, lalu buka lagi.';
  if (message.includes('undle'))
    return 'Isi paket tidak sesuai. Paket tidak bisa berisi paket lain.';
  if (message.includes('access'))
    return 'Akun Anda tidak memiliki izin untuk mengubah produk pesanan.';
  return 'Koreksi gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

type Correction = {
  reason: string;
  /** Kosong = kembalikan baris ke data marketplace. */
  sku?: string;
  quantity?: number;
  /** Isi seluruh baris. Kosong = isi paket dari Produk Master. */
  components?: {
    sku?: string;
    /** SKU yang ditandai seller sebagai produknya sendiri. */
    sellerSku?: string;
    /** Nama barang seller yang diketik. */
    name?: string;
    quantity: number;
  }[];
};

/** Menyimpan koreksi satu baris pesanan. Dipakai koreksi produk dan ubah isi paket. */
export function useOrderCorrection(
  orderId: string,
  lineKey: string,
  onSaved: () => void,
  message?: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    async mutationFn(value: Correction) {
      const { error } = await getSupabaseClient().rpc('correct_order_item', {
        p_order_id: orderId,
        p_line_key: lineKey,
        p_reason: value.reason,
        ...(value.sku === undefined
          ? {}
          : { p_sku: value.sku, p_quantity: value.quantity }),
        ...(value.components ? { p_components: value.components } : {}),
      });
      if (error) throw new Error(correctionError(error.message));
    },
    async onSuccess(_, value) {
      await Promise.all(
        [
          'order-detail',
          'marketplace-orders',
          'packing-queue',
          'stock-levels',
          'production-board',
          'sewing-queue',
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      toast.success(
        message ??
          (value.sku === undefined
            ? 'Produk dikembalikan ke data marketplace.'
            : 'Koreksi produk disimpan.'),
      );
      onSaved();
    },
  });
}
