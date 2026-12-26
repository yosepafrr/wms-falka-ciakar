import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { stockNumber } from '@/features/stock/stock-format';
import type { Json } from '@/lib/supabase/database.types';
import { PrintSheet } from './PrintSheet';
import { deadlineText, sewRowsSchema, type SewRow } from './print-lists';
import type { PdfContent } from './print-pdf';
import { sewingListQuery } from './sewing-list';
import { usePrintSheets } from './use-print-sheets';

const orderText = (row: SewRow) =>
  `Pesanan ${row.external_order_id} (${row.store_name})`;
const productText = (row: SewRow) =>
  row.variant ? `${row.product} · ${row.variant}` : row.product;

function summarize(rows: SewRow[]) {
  const orders = new Set(rows.map((row) => row.order_id)).size;
  const pieces = rows.reduce((sum, row) => sum + row.quantity, 0);
  return `${stockNumber.format(orders)} pesanan · total ${stockNumber.format(pieces)} pcs`;
}

function pdfContent(value: Json): PdfContent {
  const rows = sewRowsSchema.parse(value);
  return {
    title: 'Daftar jahit',
    summary: `${summarize(rows)} · kerjakan dari nomor 1`,
    columns: [
      { label: 'Selesai', width: 50 },
      { label: 'No.', width: 34 },
      { label: 'Barang' },
      { label: 'Jahit', width: 50, right: true },
      { label: 'Batas kirim', width: 92 },
      { label: 'Hasil jahit', width: 80 },
    ],
    rows: rows.map((row, index) => [
      { kind: 'check' },
      { kind: 'text', lines: [{ text: String(index + 1), size: 11 }] },
      {
        kind: 'text',
        lines: [
          { text: productText(row), size: 11, bold: true },
          { text: `SKU ${row.sku}`, size: 9 },
          { text: orderText(row), size: 8 },
        ],
      },
      { kind: 'quantity', value: row.quantity },
      {
        kind: 'deadline',
        urgent: row.due_status === 'overdue',
        ...deadlineText(row.due_status, row.ship_by),
      },
      // Diisi tangan oleh penjahit.
      { kind: 'write' },
    ]),
    notes: [
      {
        text: 'Catat di WMS, menu Produksi: pilih penjahitnya dan tekan Serahkan di Antrian jahit, lalu Setor ke finishing setelah selesai.',
      },
    ],
  };
}

export function SewingListPage() {
  const sheets = usePrintSheets('sewing', pdfContent);
  const list = useQuery(sewingListQuery);
  const saved = sheets.sheetId !== null;
  const rows = saved
    ? sewRowsSchema.parse(sheets.sheet.data?.rows ?? [])
    : (list.data ?? []);

  return (
    <PrintSheet
      title="Daftar jahit"
      description="Potongan yang menunggu dijahit dan belum pernah dicetak, urut dari pesanan yang harus didahulukan. Setelah dicetak, potongan ditandai dan tidak ikut di cetakan berikutnya."
      back={{ to: '/wms/production?tab=sew', label: 'Produksi' }}
      path="/wms/sewing-list"
      sheets={sheets}
      list={list}
      unit="baris jahitan"
      openLabel="belum dicatat diserahkan ke penjahit"
      onPrint={() => sheets.print()}
      empty={
        rows.length > 0
          ? undefined
          : 'Tidak ada potongan menunggu dijahit yang belum dicetak.'
      }
      summary={summarize(rows)}
      verb="dijahit"
      items={rows.map((row, index) => {
        const { label, date } = deadlineText(row.due_status, row.ship_by);
        return {
          sku: row.sku,
          orderId: row.order_id,
          name: `${index + 1}. ${productText(row)}`,
          quantity: row.quantity,
          note: orderText(row),
          deadline: `Batas kirim ${date}`,
          urgent: label,
        };
      })}
    >
      {saved && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-accent p-3 text-sm text-accent-foreground">
          <p className="min-w-48 flex-1">
            Centang hanya penanda. Pilih penjahitnya di Antrian jahit saat potongan diserahkan, lalu <b>Setor ke finishing</b> setelah selesai.
          </p>
          <Button asChild variant="outline">
            <Link to="/wms/production?tab=sew">Buka antrian jahit</Link>
          </Button>
        </div>
      )}
    </PrintSheet>
  );
}
