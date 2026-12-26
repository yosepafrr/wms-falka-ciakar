import { z } from 'zod';

const itemsSchema = z.array(
  z.object({ product: z.string(), quantity: z.number().int() }),
);

export const priorityNotesSchema = z.array(
  z.object({
    id: z.string(),
    /** taken = pesanan ini didahulukan. given = stoknya dipakai pesanan lain. */
    direction: z.enum(['taken', 'given']),
    reason: z.string(),
    byName: z.string().nullable(),
    createdAt: z.string(),
    cancelledAt: z.string().nullable(),
    orders: z.array(
      z.object({
        orderId: z.string(),
        externalOrderId: z.string(),
        storeName: z.string(),
        items: itemsSchema,
      }),
    ),
    /** Pesanan satu paket yang didahulukan bersama. Kosong selama migrasinya belum diterapkan. */
    packageOrders: z.array(z.string()).default([]),
  }),
);
export type PriorityNote = z.infer<typeof priorityNotesSchema>[number];

export const priorityPreviewSchema = z.object({
  blocker: z
    .enum(['not_waiting', 'ready', 'seller_goods', 'combined', 'no_stock'])
    .nullable(),
  /** Pesanan lain di paket marketplace yang sama dan perlu dikonfirmasi admin. Kosong selama migrasinya belum diterapkan. */
  packageOrders: z.array(z.string()).default([]),
  sources: z.array(
    z.object({
      orderId: z.string(),
      externalOrderId: z.string(),
      storeName: z.string(),
      sameStore: z.boolean(),
      orderedAt: z.string(),
      shipBy: z.string().nullable(),
      items: itemsSchema,
      missing: z.array(
        z.object({
          product: z.string(),
          quantity: z.number().int(),
          stage: z.string(),
        }),
      ),
    }),
  ),
});

export const priorityBlockers = {
  not_waiting:
    'Pesanan ini tidak lagi menunggu packing. Muat ulang antrian untuk melihat status terbarunya.',
  ready: 'Barang pesanan ini sudah lengkap, jadi bisa langsung dipacking.',
  seller_goods:
    'Barang dari seller belum diterima. Tandai diterima dulu, lalu coba lagi.',
  combined:
    'Pesanan lain di paket yang sama masih menunggu barang seller. Tandai diterima dulu, lalu coba lagi.',
  no_stock:
    'Stok yang bisa dipakai tidak cukup untuk melengkapi pesanan ini beserta pesanan lain di paket yang sama. Barangnya tidak ada di rak, atau disimpan untuk pesanan yang sudah siap dipacking.',
} as const;

export const priorityReasonSchema = z
  .string()
  .trim()
  .min(3, 'Alasan wajib diisi, minimal 3 karakter.')
  .max(500, 'Alasan maksimal 500 karakter.');

export function priorityError(message: string) {
  const blocker = Object.entries(priorityBlockers).find(([code]) =>
    message.includes(`Priority blocked: ${code}`),
  );
  if (blocker) return blocker[1];
  if (message.includes('Package confirmation'))
    return 'Isi paketnya berubah. Periksa pesanan satu paket, lalu konfirmasi lagi.';
  if (message.includes('already packed'))
    return 'Pesanan sudah dipacking. Batalkan packing lebih dulu.';
  if (message.includes('not found'))
    return 'Pesanan ini sudah tidak didahulukan. Muat ulang antrian.';
  if (message.includes('access'))
    return 'Akun Anda tidak memiliki izin untuk mendahulukan pesanan.';
  return 'Perubahan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}
