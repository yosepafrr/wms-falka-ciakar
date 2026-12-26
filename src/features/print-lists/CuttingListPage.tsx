import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Json } from '@/lib/supabase/database.types';
import { PrintSheet } from './PrintSheet';
import { cutRowsSchema, deadlineText, type CutRow } from './print-lists';
import type { PdfContent } from './print-pdf';
import { usePrintSheets } from './use-print-sheets';

/** Batch besar cukup menampilkan beberapa pesanan agar daftar tetap ringkas. */
const maxOrders = 6;

function orderText({ orders }: CutRow) {
  const hidden = orders.length - maxOrders;
  const shown = orders
    .slice(0, maxOrders)
    .map(
      (order) =>
        `${order.externalOrderId} (${order.storeName}) ×${stockNumber.format(order.quantity)}`,
    )
    .join(', ');
  return `Untuk ${shown}${hidden > 0 ? `, dan ${stockNumber.format(hidden)} pesanan lain` : ''}`;
}

function summarize(rows: CutRow[]) {
  const pieces = rows.reduce((sum, row) => sum + row.to_cut, 0);
  return `${stockNumber.format(rows.length)} SKU · total ${stockNumber.format(pieces)} pcs`;
}

function pdfContent(value: Json): PdfContent {
  const rows = cutRowsSchema.parse(value);
  return {
    title: 'Daftar potong',
    summary: summarize(rows),
    columns: [
      { label: 'Selesai', width: 50 },
      { label: 'Barang' },
      { label: 'Potong', width: 54, right: true },
      { label: 'Batas kirim terdekat', width: 106 },
      { label: 'Hasil potong', width: 88 },
    ],
    rows: rows.map((row) => [
      { kind: 'check' },
      {
        kind: 'text',
        lines: [
          { text: row.display_name, size: 11, bold: true },
          { text: `SKU ${row.sku}`, size: 9 },
          { text: orderText(row), size: 8 },
        ],
      },
      { kind: 'quantity', value: row.to_cut },
      {
        kind: 'deadline',
        urgent: row.due_status === 'overdue',
        ...deadlineText(row.due_status, row.ship_by),
      },
      // Diisi tangan oleh tukang potong.
      { kind: 'write' },
    ]),
    notes: [
      {
        text: 'Setelah selesai, catat hasilnya di WMS: Produksi, Antrian potong, Catat potong.',
      },
    ],
  };
}

export function CuttingListPage() {
  const sheets = usePrintSheets('cutting', pdfContent);
  const list = useQuery({
    queryKey: ['production-board', 'cutting-list'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_cutting_list')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the cutting list.');
      return cutRowsSchema.parse(data);
    },
  });
  const saved = sheets.sheetId !== null;
  const rows = saved
    ? cutRowsSchema.parse(sheets.sheet.data?.rows ?? [])
    : (list.data ?? []);

  return (
    <PrintSheet
      title="Daftar potong"
      description="Kekurangan barang yang belum pernah dicetak, digabung per SKU. Setelah dicetak, jumlahnya ditandai dan tidak ikut di cetakan berikutnya."
      back={{ to: '/wms/production', label: 'Produksi' }}
      path="/wms/cutting-list"
      sheets={sheets}
      list={list}
      unit="SKU"
      openLabel="belum dicatat selesai dipotong"
      onPrint={() => sheets.print()}
      empty={
        rows.length > 0
          ? undefined
          : 'Tidak ada kebutuhan potong yang belum dicetak.'
      }
      summary={summarize(rows)}
      verb="dipotong"
      items={rows.map((row) => {
        const { label, date } = deadlineText(row.due_status, row.ship_by);
        return {
          sku: row.sku,
          name: row.display_name,
          quantity: row.to_cut,
          note: orderText(row),
          deadline: `Batas kirim ${date}`,
          urgent: label,
        };
      })}
    >
      {saved && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-accent p-3 text-sm text-accent-foreground">
          <p className="min-w-48 flex-1">
            Centang hanya penanda. Hasil potong tetap dicatat di Antrian potong
            agar masuk ke antrian jahit.
          </p>
          <Button asChild variant="outline">
            <Link to="/wms/production?tab=cut">Catat hasil potong</Link>
          </Button>
        </div>
      )}
    </PrintSheet>
  );
}
