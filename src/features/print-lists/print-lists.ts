import { z } from 'zod';
import { sellerItemsSchema } from '@/features/packing/packing-format';

const shortDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
});

/** Kertas dicetak hitam putih, jadi tenggat ditulis dengan kata. */
export function deadlineText(status: string | null, shipBy: string | null) {
  if (!shipBy) return { label: null, date: '–' };
  return {
    label:
      status === 'overdue'
        ? 'Terlambat'
        : status === 'today'
          ? 'Hari ini'
          : null,
    date: shortDate.format(new Date(shipBy)),
  };
}

const pickItemsSchema = z.array(
  z.object({
    sku: z.string(),
    product: z.string(),
    quantity: z.number().int(),
  }),
);
export type PickItem = z.infer<typeof pickItemsSchema>[number];

const combinedSchema = z.array(
  z.object({ id: z.string(), externalOrderId: z.string() }),
);

const cuttingOrdersSchema = z.array(
  z.object({
    externalOrderId: z.string(),
    storeName: z.string(),
    quantity: z.number().int(),
  }),
);

/** Berlaku untuk daftar langsung dan isi cetakan yang tersimpan. */
export const pickRowsSchema = z.array(
  z
    .object({
      id: z.string(),
      external_order_id: z.string(),
      store_name: z.string(),
      platform: z.enum(['shopee', 'tiktok']),
      ship_by: z.string().nullable(),
      due_status: z.string().nullable(),
      buyer_message: z.string().nullable(),
      tracking_numbers: z.array(z.string()),
      items: pickItemsSchema,
      seller_items: sellerItemsSchema,
      combined_orders: combinedSchema,
      replaces_sheet: z.number().nullable(),
    })
    .transform(({ seller_items, combined_orders, ...row }) => ({
      ...row,
      sellerItems: seller_items,
      combined: combined_orders,
    })),
);

export const cutRowsSchema = z.array(
  z.object({
    sku: z.string(),
    display_name: z.string(),
    to_cut: z.number().int(),
    ship_by: z.string().nullable(),
    due_status: z.string().nullable(),
    orders: cuttingOrdersSchema,
  }),
);

/** Pesanan satu paket dicetak berurutan, mengikuti yang batas kirimnya paling dekat. */
export function keepPackagesTogether<
  Order extends { id: string; combined: { id: string }[] },
>(orders: Order[]): Order[] {
  const placed = new Set<string>();
  return orders.flatMap((order) => {
    const ids = new Set([order.id, ...order.combined.map(({ id }) => id)]);
    const group = orders.filter(({ id }) => ids.has(id) && !placed.has(id));
    if (placed.has(order.id)) return [];
    for (const { id } of group) placed.add(id);
    return group;
  });
}

/** Jumlahkan barang yang sama supaya cukup sekali ke rak. */
export function totalPicks(lists: PickItem[][]): PickItem[] {
  const totals = new Map<string, PickItem>();
  for (const item of lists.flat()) {
    const known = totals.get(item.sku);
    totals.set(item.sku, {
      ...item,
      quantity: item.quantity + (known?.quantity ?? 0),
    });
  }
  return [...totals.values()].sort(
    (a, b) =>
      a.product.localeCompare(b.product, 'id') ||
      a.sku.localeCompare(b.sku, 'id'),
  );
}
