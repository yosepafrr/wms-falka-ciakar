import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { getSupabaseClient } from '@/lib/supabase/client';

export const returnReasons = {
  customer_return: 'Retur pembeli',
  failed_delivery: 'Gagal kirim',
} as const;
export type ReturnReason = keyof typeof returnReasons;

export const conditions = [
  { key: 'good', label: 'Bagus' },
  { key: 'repair', label: 'Perlu diperbaiki' },
  { key: 'damaged', label: 'Tidak layak jual' },
] as const;
export type Condition = (typeof conditions)[number]['key'];

const orderItemsSchema = z.array(
  z.object({
    key: z.string(),
    bySeller: z.boolean(),
    sku: z.string().nullable(),
    product: z.string(),
    variant: z.string().nullable(),
    imageUrl: z.string().nullable(),
    quantity: z.number().int(),
    returned: z.number().int(),
  }),
);
export type ReturnItem = z.infer<typeof orderItemsSchema>[number];

const receivedItemsSchema = z.array(
  z.object({
    key: z.string(),
    bySeller: z.boolean(),
    sku: z.string().nullable(),
    product: z.string(),
    good: z.number().int(),
    repair: z.number().int(),
    damaged: z.number().int(),
    note: z.string().nullable(),
  }),
);

const claimedItemsSchema = z.array(
  z.object({
    product: z.string().nullish(),
    variant: z.string().nullish(),
    sku: z.string().nullish(),
    quantity: z.number().int(),
  }),
);
export type ClaimedItem = z.infer<typeof claimedItemsSchema>[number];

const marketplaceReturnsSchema = z
  .array(
    z.object({
      id: z.string(),
      returnId: z.string(),
      trackingNumber: z.string().nullable(),
      reason: z.string().nullable(),
      items: claimedItemsSchema,
      /** Retur inilah yang resinya discan. */
      matched: z.boolean(),
      received: z.boolean(),
    }),
  )
  .default([]);
export type MarketplaceReturn = z.infer<
  typeof marketplaceReturnsSchema
>[number];

/** Fungsi retur belum ada di server yang belum memakai migrasinya. */
const isMissing = (code: string) => code === 'PGRST202';

export async function findReturnOrders(code: string) {
  const { data, error } = await getSupabaseClient().rpc('find_return_orders', {
    p_code: code,
  });
  if (error)
    throw new Error(
      isMissing(error.code)
        ? 'Terima retur belum dipasang di server ini.'
        : 'Pencarian gagal. Periksa koneksi Anda, lalu scan lagi.',
    );
  return data.map((order) => ({
    ...order,
    items: orderItemsSchema.parse(order.items),
    marketplaceReturns: marketplaceReturnsSchema.parse(
      order.marketplace_returns,
    ),
  }));
}
export type ReturnOrder = Awaited<ReturnType<typeof findReturnOrders>>[number];

export async function readReturns(
  filter: { offset: number } | { orderId: string },
  signal: AbortSignal,
) {
  const { data, error } = await getSupabaseClient()
    .rpc(
      'get_order_returns',
      'orderId' in filter
        ? { p_order_id: filter.orderId }
        : { p_offset: filter.offset },
    )
    .abortSignal(signal);
  if (error) {
    if (isMissing(error.code)) return [];
    throw new Error('Could not read the returns.');
  }
  return data.map((entry) => ({
    ...entry,
    items: receivedItemsSchema.parse(entry.items),
  }));
}
export type ReturnEntry = Awaited<ReturnType<typeof readReturns>>[number];

/** Penerimaan di toko seller. Nama petugas gudang tidak dikirim ke seller. */
export async function readSellerReturns(
  offset: number,
  signal: AbortSignal,
): Promise<ReturnEntry[]> {
  const { data, error } = await getSupabaseClient()
    .rpc('get_seller_received_returns', { p_offset: offset })
    .abortSignal(signal);
  if (error) throw new Error('Could not read the seller returns.');
  return data.map((entry) => ({
    ...entry,
    received_by_name: 'Gudang',
    cancelled_at: null,
    cancelled_by_name: null,
    items: receivedItemsSchema.parse(entry.items),
  }));
}

export const caseBuckets = [
  { key: 'missing', label: 'Belum kembali' },
  { key: 'transit', label: 'Di perjalanan' },
  { key: 'request', label: 'Belum dikirim pembeli' },
  { key: 'closed', label: 'Ditutup' },
] as const;
export type CaseBucket = (typeof caseBuckets)[number]['key'];

export async function readReturnCases(
  bucket: CaseBucket,
  offset: number,
  signal: AbortSignal,
) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_return_cases', { p_bucket: bucket, p_offset: offset })
    .abortSignal(signal);
  if (error) throw new Error('Could not read the return cases.');
  return data.map((entry) => ({
    ...entry,
    items: claimedItemsSchema.parse(entry.items),
  }));
}
export type ReturnCase = Awaited<ReturnType<typeof readReturnCases>>[number];

export async function readSellerReturnCases(
  bucket: CaseBucket,
  offset: number,
  signal: AbortSignal,
): Promise<ReturnCase[]> {
  const { data, error } = await getSupabaseClient()
    .rpc('get_seller_return_cases', { p_bucket: bucket, p_offset: offset })
    .abortSignal(signal);
  if (error) throw new Error('Could not read the seller return cases.');
  return data.map((entry) => ({
    ...entry,
    closed_by_name: 'gudang',
    items: claimedItemsSchema.parse(entry.items),
  }));
}

// Kode alasan dari Data Definition Shopee. TikTok mengirim teksnya langsung.
const shopeeReasons: Record<string, string> = {
  NONRECEIPT: 'Paket tidak diterima',
  WRONG_ITEM: 'Barang salah',
  ITEM_WRONGDAMAGED: 'Barang salah atau rusak',
  ITEM_DAMAGED: 'Barang rusak',
  PHYSICAL_DMG: 'Barang rusak',
  FUNCTIONAL_DMG: 'Barang tidak berfungsi',
  DAMAGED_PACKAGE: 'Kemasan rusak',
  DIFF_DESC: 'Tidak sesuai deskripsi',
  DIFFERENT_DESCRIPTION: 'Tidak sesuai deskripsi',
  ITEM_MISSING: 'Barang kurang',
  ITEM_NOT_FIT: 'Ukuran tidak pas',
  SIZE_DEVIATION: 'Ukuran tidak sesuai',
  ITEM_FAKE: 'Barang palsu',
  CHANGE_MIND: 'Berubah pikiran',
  CHANGE_OF_MIND: 'Berubah pikiran',
  SELLER_SENT_WRONG_ITEM: 'Penjual salah kirim',
  OTHER: 'Lainnya',
};
export const claimReason = (reason: string) => shopeeReasons[reason] ?? reason;

/** Gudang membaca SKU, seller membaca nama produk. */
export const claimedItems = (items: ClaimedItem[], forSeller = false) =>
  items
    .map((item) =>
      !forSeller && item.sku
        ? `${item.quantity} × ${item.sku}`
        : `${item.quantity} × ${[item.product ?? item.sku ?? 'Produk tanpa nama', item.variant].filter(Boolean).join(', ')}`,
    )
    .join('; ');

export function returnError(message: string | undefined) {
  if (message?.includes('already used'))
    return 'Barang retur ini sudah dipakai atau sudah diproses, jadi penerimaannya tidak bisa dibatalkan. Sesuaikan stoknya lewat Stok Gudang.';
  if (message?.includes('already cancelled'))
    return 'Penerimaan ini sudah dibatalkan.';
  if (message?.includes('out of range'))
    return 'Jumlahnya melebihi barang yang belum kembali. Scan lagi untuk memuat data terbaru.';
  if (message?.includes('not left'))
    return 'Pesanan ini belum dikirim, jadi belum bisa diretur.';
  if (message?.includes('note is required'))
    return 'Isi alasan untuk barang yang perlu diperbaiki atau tidak layak jual.';
  if (message?.includes('Choose the'))
    return 'Pesanan ini punya lebih dari satu retur. Pilih retur yang paketnya sedang dibuka.';
  if (message?.includes('Closing note'))
    return 'Tulis hasil akhirnya, minimal tiga huruf.';
  if (message?.includes('case was not found'))
    return 'Kasus ini sudah berubah. Muat ulang halamannya.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses untuk menerima retur.';
  return 'Perubahan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

export function useInvalidateReturns() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        'order-returns',
        'return-cases',
        'order-detail',
        'marketplace-orders',
        'marketplace-order-counts',
        'packing-queue',
        'packing-counts',
        'stock-levels',
        'stock-movements',
        'production-board',
        'sewing-queue',
        'dashboard-summary',
      ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
}
