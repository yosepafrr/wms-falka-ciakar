import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { platformLabels } from '@/features/orders/order-format';

export const queueItemsSchema = z.array(
  z.object({
    sku: z.string(),
    product: z.string(),
    variant: z.string().nullable(),
    imageUrl: z.string().nullable(),
    quantity: z.number().int(),
    short: z.number().int(),
    stage: z.string().optional(),
  }),
);

export const sellerItemsSchema = z
  .array(
    z.object({
      key: z.string(),
      sku: z.string().nullable(),
      product: z.string().nullable(),
      variant: z.string().nullable(),
      imageUrl: z.string().nullable(),
      quantity: z.number().int(),
      /** false = SKU-nya kosong atau belum ada di Produk Master. */
      registered: z.boolean(),
      receivedAt: z.string().nullable(),
    }),
  )
  // Database yang belum memakai migrasi terbaru tidak mengirim kolom ini.
  .default([]);
export type SellerItem = z.infer<typeof sellerItemsSchema>[number];

export function platformName(platform: string) {
  return platformLabels[platform] ?? platform;
}

export function packingError(message: string | undefined) {
  if (message?.includes('Shipment is not arranged'))
    return 'Atur pengiriman di Daftar Pesanan sebelum menandai pesanan sudah dipacking.';
  if (message?.includes('Shipping labels are not printed'))
    return 'Cetak resi semua paket di Daftar Pesanan sebelum menandai pesanan sudah dipacking.';
  if (message?.includes('not enough'))
    return 'Stok rak belum cukup, atau masih dipakai pesanan yang lebih lama. Pack pesanan lama lebih dulu atau catat barang masuk.';
  if (message?.includes('not received'))
    return 'Barang dari seller belum ditandai diterima.';
  if (message?.includes('Seller item'))
    return 'Isi pesanan sudah berubah. Muat ulang halaman, lalu coba lagi.';
  if (message?.includes('returned goods'))
    return 'Barang pesanan ini sudah diterima di Retur, jadi packing-nya tidak bisa dibatalkan.';
  if (message?.includes('not chosen'))
    return 'Cara penyerahan pesanan manual ini belum dipilih.';
  if (message?.includes('handed over'))
    return 'Pesanan manual ini sudah diserahkan, jadi packing-nya tidak bisa dibatalkan.';
  if (message?.includes('already packed'))
    return 'Pesanan ini sudah ditandai dipacking.';
  if (message?.includes('not awaiting'))
    return 'Status pesanan sudah berubah dan tidak lagi menunggu dikirim. Muat ulang antrian.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses packing.';
  return 'Perubahan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

export function useInvalidatePacking() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        'packing-queue',
        'packing-counts',
        'packed-orders',
        'stock-levels',
        'stock-movements',
        'order-detail',
      ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
}
