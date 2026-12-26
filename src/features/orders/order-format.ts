import { z } from 'zod';

export const orderNumber = new Intl.NumberFormat('id-ID');
export const orderDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
export const orderDay = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeZone: 'Asia/Jakarta',
});
const wibDayParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Perkiraan tanggal batal otomatis Shopee (ADR-033), sama dengan `wms_private.auto_cancel_date`. */
export function estimatedShopeeCancelDate(order: {
  platform: string;
  source_status: string;
  status_group: string;
  shipping_service?: string | null;
  shipping_carrier?: string | null;
  ship_by?: string | null;
  cancel_by?: string | null;
}) {
  if (
    order.platform !== 'shopee' ||
    order.cancel_by ||
    !order.ship_by ||
    !['ready', 'arranged', 'packed'].includes(order.status_group)
  ) {
    return null;
  }
  const shipBy = new Date(order.ship_by);
  if (Number.isNaN(shipBy.getTime())) return null;
  const service = [order.shipping_service, order.shipping_carrier]
    .filter(Boolean)
    .join(' ');
  const days =
    order.source_status === 'READY_TO_SHIP'
      ? 1
      : /(next|same) ?day|instant/i.test(service)
        ? 2
        : 3;
  const [year, month, day] = wibDayParts.format(shipBy).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days));
}

/** Label kelompok status marketplace (ADR-014). */
export const groupLabels: Record<string, string> = {
  unpaid: 'Belum Bayar',
  ready: 'Perlu Diproses',
  arranged: 'Telah Diproses',
  packed: 'Sudah Dipacking',
  shipped: 'Dikirim',
  completed: 'Selesai',
  failed: 'Pengantaran Gagal',
  returned: 'Pengembalian',
  cancelled: 'Dibatalkan',
  other: 'Lainnya',
};
export const groupTone: Record<string, string> = {
  unpaid: 'bg-muted text-muted-foreground',
  ready: 'bg-warning text-warning-foreground',
  arranged: 'bg-accent text-accent-foreground',
  packed: 'bg-success text-success-foreground',
  shipped: 'bg-accent text-accent-foreground',
  completed: 'bg-success text-success-foreground',
  failed: 'bg-danger text-danger-foreground',
  returned: 'bg-danger text-danger-foreground',
  cancelled: 'bg-danger text-danger-foreground',
  other: 'bg-muted text-muted-foreground',
};
export const platformLabels: Record<string, string> = {
  shopee: 'Shopee',
  tiktok: 'TikTok Shop',
  manual: 'Manual',
};

const imageUrl = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .nullish()
  .catch(null);
export const itemsSchema = z.array(
  z.object({
    lineKey: z.string().optional(),
    product: z.string(),
    variant: z.string().nullish(),
    sku: z.string().nullish(),
    quantity: z.number().int().positive(),
    imageUrl,
    corrected: z.boolean().optional(),
    originalProduct: z.string().nullish(),
    originalVariant: z.string().nullish(),
    originalSku: z.string().nullish(),
    originalQuantity: z.number().optional(),
    /** Ada bila isi paket diubah khusus untuk baris pesanan ini. */
    contents: z.array(z.unknown()).optional(),
    components: z
      .array(
        z.object({
          sku: z.string(),
          product: z.string(),
          quantity: z.number().int(),
        }),
      )
      .optional(),
  }),
);
export type OrderItem = z.infer<typeof itemsSchema>[number];

/** SKU dan jumlahnya masih sama dengan data marketplace. */
export function matchesOriginal(item: OrderItem) {
  return (
    !item.corrected ||
    ((item.originalSku ?? '').trim() === (item.sku ?? '').trim() &&
      item.originalQuantity === item.quantity)
  );
}

export const packagesSchema = z.array(
  z.object({
    id: z.string(),
    trackingNumber: z.string().nullish(),
    carrier: z.string().nullish(),
    printCount: z.number().int(),
    printedAt: z.string().nullable(),
    /** Pesanan lain di paket yang sama. Kosong selama migrasi paket gabungan belum diterapkan. */
    combinedOrders: z
      .array(z.object({ id: z.string(), externalOrderId: z.string() }))
      .default([]),
  }),
);
export type OrderPackage = z.infer<typeof packagesSchema>[number];

/** Satu paket yang akan diatur pengirimannya atau dicetak labelnya. */
export type PackageTarget = {
  orderId: string;
  externalOrderId: string;
  platform: string;
  storeName: string;
  item: OrderPackage;
};
export const packageKey = (target: PackageTarget) =>
  `${target.orderId}:${target.item.id}`;

/** Status marketplace setelah pengiriman diatur dan sebelum paket diserahkan ke kurir. */
export function canPrintLabel(sourceStatus: string) {
  return ['PROCESSED', 'AWAITING_COLLECTION', 'PARTIALLY_SHIPPING'].includes(
    sourceStatus,
  );
}

/** Status marketplace yang menunggu penjual mengatur pengiriman. */
export function canArrangeShipment(sourceStatus: string) {
  return ['READY_TO_SHIP', 'AWAITING_SHIPMENT'].includes(sourceStatus);
}

/** Tahap kerja di tab Perlu Dikirim, sesuai urutan pengerjaannya. */
export const stages = [
  { value: 'pending', label: 'Perlu Diproses', group: 'ready' },
  { value: 'done', label: 'Telah Diproses', group: 'arranged' },
  { value: 'packed', label: 'Sudah Dipacking', group: 'packed' },
] as const;
export type Processed = 'all' | (typeof stages)[number]['value'];

/** Saringan pesanan yang perlu perhatian, sama dengan `p_attention` di database. */
export const attentionLabels = {
  cancel_request: 'Pembeli minta batal',
  cancel_today: 'Terancam batal hari ini',
  cancel_tomorrow: 'Terancam batal besok',
  overdue: 'Lewat batas kirim',
  today: 'Batas kirim hari ini',
  unprinted: 'Label belum dicetak',
  message: 'Ada catatan pembeli',
} as const;
export type Attention = keyof typeof attentionLabels;
