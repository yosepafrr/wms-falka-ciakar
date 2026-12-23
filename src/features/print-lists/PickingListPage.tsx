import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Json } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utils';
import { PrintSheet } from './PrintSheet';
import { pickRowsSchema, totalPicks, type PickRow } from './print-lists';
import type { PdfContent } from './print-pdf';
import { usePrintSheets } from './use-print-sheets';

const changedNote =
  'Isi pesanan ini berubah setelah dicetak. Cocokkan dengan barang yang sudah diambil:';

function changedLines(orders: PickRow[]) {
  return orders
    .filter((order) => order.replaces_sheet !== null)
    .map(
      (order) =>
        `${order.external_order_id} (cetakan lama no. ${order.replaces_sheet}): ${order.items
          .map(
            (item) => `${item.product} ×${stockNumber.format(item.quantity)}`,
          )
          .join(', ')}`,
    );
}

function summarize(orders: PickRow[], label = '') {
  const totals = totalPicks(orders.map((order) => order.items));
  const pieces = totals.reduce((sum, item) => sum + item.quantity, 0);
  return {
    totals,
    summary: `${stockNumber.format(orders.length)} pesanan${label} · ${stockNumber.format(pieces)} pcs dari ${stockNumber.format(totals.length)} SKU`,
  };
}

function pdfContent(rows: Json): PdfContent {
  const orders = pickRowsSchema.parse(rows);
  const { totals, summary } = summarize(orders);
  const changed = changedLines(orders);
  return {
    title: 'Daftar ambil barang',
    summary,
    columns: [
      { label: 'Ambil', width: 46 },
      { label: 'Barang' },
      { label: 'SKU', width: 150 },
      { label: 'Jumlah', width: 56, right: true },
    ],
    rows: totals.map((item) => [
      { kind: 'check' },
      { kind: 'text', lines: [{ text: item.product, size: 11, bold: true }] },
      { kind: 'text', lines: [{ text: item.sku, size: 9 }] },
      { kind: 'quantity', value: item.quantity },
    ]),
    notes:
      changed.length > 0
        ? [
            { text: changedNote, bold: true },
            ...changed.map((text) => ({ text })),
          ]
        : [],
  };
}

export function PickingListPage() {
  const sheets = usePrintSheets('picking', pdfContent);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const list = useQuery({
    queryKey: ['packing-queue', 'picking-list'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_picking_list')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the picking list.');
      return pickRowsSchema.parse(data);
    },
  });
  const all = list.data ?? [];
  const urgentIds = new Set(
    all
      .filter((order) => order.due_status)
      .flatMap((order) => [
        order.id,
        ...order.combined_orders.map(({ id }) => id),
      ]),
  );
  const urgent = all.filter((order) => urgentIds.has(order.id));
  const unprinted = urgentOnly ? urgent : all;
  const saved = sheets.sheetId !== null;
  const orders = saved
    ? pickRowsSchema.parse(sheets.sheet.data?.rows ?? [])
    : unprinted;
  const changed = changedLines(orders);
  const { totals, summary } = summarize(
    orders,
    urgentOnly && !saved ? ' yang harus dikirim hari ini' : '',
  );

  return (
    <PrintSheet
      title="Daftar ambil barang"
      description="Pesanan siap dipacking yang belum pernah dicetak. Setelah dicetak, pesanan ditandai dan tidak ikut di cetakan berikutnya."
      back={{ to: '/wms/packing', label: 'Antrian Packing' }}
      path="/wms/picking-list"
      sheets={sheets}
      list={list}
      unit="pesanan"
      onPrint={() => sheets.print(unprinted.map(({ id }) => id))}
      empty={
        orders.length > 0
          ? undefined
          : urgentOnly && all.length > 0
            ? 'Tidak ada pesanan baru yang harus dikirim hari ini.'
            : 'Tidak ada pesanan siap yang belum dicetak.'
      }
      summary={summary}
      verb="diambil"
      items={totals.map((item) => ({
        sku: item.sku,
        name: item.product,
        quantity: item.quantity,
      }))}
      controls={
        <div
          role="group"
          aria-label="Pesanan yang dicetak"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              [false, 'Semua yang siap', all.length],
              [true, 'Harus dikirim hari ini', urgent.length],
            ] as const
          ).map(([value, label, count]) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              aria-pressed={urgentOnly === value}
              className={cn(
                urgentOnly === value &&
                  'border-primary bg-accent text-accent-foreground ring-1 ring-primary',
              )}
              onClick={() => setUrgentOnly(value)}
            >
              {label}
              {list.isSuccess && ` (${stockNumber.format(count)})`}
            </Button>
          ))}
        </div>
      }
    >
      {changed.length > 0 && (
        <div className="space-y-1 rounded-md border bg-warning p-3 text-sm text-warning-foreground wrap-anywhere">
          <p className="font-semibold">{changedNote}</p>
          <ul>
            {changed.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </PrintSheet>
  );
}
