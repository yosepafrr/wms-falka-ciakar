import { z } from 'zod';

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

const cuttingOrdersSchema = z.array(
  z.object({
    externalOrderId: z.string(),
    storeName: z.string(),
    quantity: z.number().int(),
  }),
);

/** Berlaku untuk daftar langsung dan isi cetakan yang tersimpan. */
export const pickRowsSchema = z.array(
  z.object({
    id: z.string(),
    external_order_id: z.string(),
    due_status: z.string().nullable(),
    items: pickItemsSchema,
    combined_orders: z.array(z.object({ id: z.string() })),
    replaces_sheet: z.number().nullable(),
  }),
);

export type PickRow = z.infer<typeof pickRowsSchema>[number];

export const cutRowsSchema = z
  .array(
    z.object({
      sku: z.string(),
      to_cut: z.number().int(),
      ship_by: z.string().nullable(),
      due_status: z.string().nullable(),
      orders: cuttingOrdersSchema,
    }),
  )
  .transform((rows) => rows.sort((a, b) => a.sku.localeCompare(b.sku, 'id')));

export const sewRowsSchema = z.array(
  z.object({
    order_id: z.string(),
    external_order_id: z.string(),
    store_name: z.string(),
    sku: z.string(),
    product: z.string(),
    variant: z.string().nullable(),
    quantity: z.number().int(),
    ship_by: z.string().nullable(),
    due_status: z.string().nullable(),
  }),
);
export type SewRow = z.infer<typeof sewRowsSchema>[number];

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
  return [...totals.values()].sort((a, b) => a.sku.localeCompare(b.sku, 'id'));
}

export type CutRow = z.infer<typeof cutRowsSchema>[number];
