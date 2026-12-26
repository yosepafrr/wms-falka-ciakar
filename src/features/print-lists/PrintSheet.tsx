import { useState, type ReactNode } from 'react';
import { ArrowLeft, FileText, Printer, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { Checklist, type ChecklistItem } from './Checklist';
import { opensInNewTab, type usePrintSheets } from './use-print-sheets';

type ListQuery = {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
};
type Sheets = ReturnType<typeof usePrintSheets>;

const printTime = (value: string | Date) =>
  `${stockDate.format(new Date(value))} WIB`;

function SheetActions({ sheets }: { sheets: Sheets }) {
  const [confirming, setConfirming] = useState(false);
  const { sheet, cancel } = sheets;
  if (!sheet.data || sheet.data.cancelled_at) return null;
  const { id } = sheet.data;
  if (!confirming)
    return (
      <Button
        type="button"
        variant="outline"
        onClick={() => setConfirming(true)}
      >
        Batalkan cetakan
      </Button>
    );
  return (
    <div className="w-full space-y-3 rounded-xl border bg-card p-4">
      <p className="text-sm">
        Isi cetakan no. {id} akan muncul lagi di daftar yang belum dicetak.
        Buang kertasnya agar barang tidak dikerjakan dua kali.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate(id)}
        >
          {cancel.isPending ? 'Membatalkan…' : 'Ya, batalkan cetakan'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={cancel.isPending}
          onClick={() => setConfirming(false)}
        >
          Kembali
        </Button>
      </div>
    </div>
  );
}

function History({
  sheets,
  path,
  unit,
  openLabel,
}: {
  sheets: Sheets;
  path: string;
  unit: string;
  openLabel?: string;
}) {
  const { history, sheetId } = sheets;
  return (
    <section aria-labelledby="print-history" className="space-y-3">
      <h2 id="print-history" className="text-lg font-semibold">
        Riwayat cetakan
      </h2>
      {history.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat riwayat…
        </p>
      )}
      {history.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Riwayat cetakan gagal dimuat.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void history.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {history.data?.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          Belum ada cetakan.
        </p>
      )}
      {history.data && history.data.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {history.data.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div className="min-w-0 text-sm wrap-anywhere">
                <p className="font-semibold">
                  No. {row.id} · {printTime(row.printed_at)}
                </p>
                <p className="text-muted-foreground">
                  {stockNumber.format(row.row_count)} {unit}
                  {row.printed_by_name && ` · oleh ${row.printed_by_name}`}
                </p>
                {row.cancelled_at ? (
                  <p className="text-danger-foreground">Dibatalkan</p>
                ) : (
                  row.open_quantity > 0 && (
                    <p>
                      {stockNumber.format(row.open_quantity)} pcs {openLabel}
                    </p>
                  )
                )}
              </div>
              {row.id === sheetId ? (
                <span className="text-sm text-muted-foreground">
                  Sedang dibuka
                </span>
              ) : (
                <Button asChild variant="outline">
                  <Link
                    to={`${path}?sheet=${row.id}`}
                    aria-label={`Buka cetakan no. ${row.id}`}
                  >
                    Buka
                  </Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Daftar yang belum dicetak, atau daftar centang dari cetakan yang tersimpan. */
export function PrintSheet({
  title,
  description,
  path,
  back,
  sheets,
  list,
  empty,
  controls,
  summary,
  unit,
  openLabel,
  onPrint,
  items,
  verb,
  children,
}: {
  title: string;
  description: string;
  path: string;
  back: { to: string; label: string };
  sheets: Sheets;
  /** Isi yang belum dicetak. */
  list: ListQuery;
  /** Pesan jika tidak ada yang dicetak. */
  empty?: string;
  controls?: ReactNode;
  summary: string;
  unit: string;
  /** Keterangan jumlah cetakan yang hasilnya belum dicatat. */
  openLabel?: string;
  onPrint: () => void;
  items: ChecklistItem[];
  /** Kata kerja centang, misalnya diambil. */
  verb: string;
  /** Catatan di bawah daftar. */
  children?: ReactNode;
}) {
  const saved = sheets.sheetId !== null;
  const sheet = sheets.sheet.data;
  const query = saved ? sheets.sheet : list;
  const ready = !query.isPending && !query.isError;
  const blank = !saved && empty;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Button asChild variant="ghost" className="-ml-3">
          <Link to={saved ? path : back.to}>
            <ArrowLeft aria-hidden />
            {saved ? 'Daftar yang belum dicetak' : back.label}
          </Link>
        </Button>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            {saved ? `${title} no. ${sheets.sheetId}` : title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {saved
              ? 'Centang barang yang sudah selesai. Centang tersimpan dan terlihat di semua perangkat gudang.'
              : description}
          </p>
        </div>
        {!saved && controls}
        <div className="flex flex-wrap gap-2">
          {saved ? (
            <>
              <Button
                type="button"
                disabled={
                  !sheet || Boolean(sheet.cancelled_at) || sheets.pdf.isPending
                }
                onClick={() => sheet && sheets.openPdf(sheet.id)}
              >
                <FileText aria-hidden />
                {sheets.pdf.isPending
                  ? 'Menyiapkan PDF…'
                  : opensInNewTab()
                    ? 'Buka PDF'
                    : 'Simpan PDF'}
              </Button>
              <SheetActions key={sheets.sheetId} sheets={sheets} />
            </>
          ) : (
            <>
              <Button
                type="button"
                disabled={
                  !ready ||
                  Boolean(blank) ||
                  query.isFetching ||
                  sheets.create.isPending
                }
                onClick={onPrint}
              >
                <Printer aria-hidden />
                {sheets.create.isPending ? 'Menyimpan…' : 'Cetak dan tandai'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                <RefreshCw aria-hidden />
                {query.isFetching ? 'Memuat…' : 'Muat data terbaru'}
              </Button>
            </>
          )}
        </div>
      </div>
      {query.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat daftar…
        </p>
      )}
      {query.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Daftar gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void query.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {ready && blank && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {empty}
        </p>
      )}
      {ready && !blank && (
        <section aria-label="Isi daftar" className="space-y-3">
          <div className="text-sm">
            <p className="font-semibold">{summary}</p>
            {sheet && (
              <p className="text-muted-foreground">
                Dicetak {printTime(sheet.printed_at)}
                {sheet.printed_by_name && ` oleh ${sheet.printed_by_name}`}
              </p>
            )}
            {sheet?.cancelled_at && (
              <p className="font-semibold text-danger-foreground">
                Cetakan ini dibatalkan. Jangan dikerjakan lagi.
              </p>
            )}
          </div>
          <Checklist
            key={sheet?.id ?? 'new'}
            items={items}
            verb={verb}
            sheet={
              sheet && { id: sheet.id, active: sheet.cancelled_at === null }
            }
          />
          {children}
        </section>
      )}
      <History sheets={sheets} path={path} unit={unit} openLabel={openLabel} />
    </div>
  );
}
