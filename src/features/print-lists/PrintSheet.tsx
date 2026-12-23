import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, Printer, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { BrandMark } from '@/app/BrandMark';
import { Button } from '@/components/ui/button';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { deadlineText } from './print-lists';
import type { usePrintSheets } from './use-print-sheets';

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
}: {
  sheets: Sheets;
  path: string;
  unit: string;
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
                      {stockNumber.format(row.open_quantity)} pcs belum dicatat
                      selesai dipotong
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

/** Pratinjau kertas A4. Saat dicetak hanya isi `.print-sheet` yang keluar. */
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
  onPrint,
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
  onPrint: () => void;
  children: ReactNode;
}) {
  const [reprint, setReprint] = useState<{ id: number; at: Date }>();
  const saved = sheets.sheetId !== null;
  const sheet = sheets.sheet.data;
  const query = saved ? sheets.sheet : list;
  const ready = !query.isPending && !query.isError;
  const blank = !saved && empty;
  const reprintedAt = sheet && reprint?.id === sheet.id ? reprint.at : null;

  function printAgain(id: number) {
    // Waktu cetak ulang harus sudah ada di kertas sebelum dialog cetak dibuka.
    flushSync(() => setReprint({ id, at: new Date() }));
    window.print();
  }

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
              ? 'Isi cetakan ini sudah ditandai dicetak dan tidak ikut di cetakan berikutnya. Jika kertasnya tidak keluar, cetak ulang di sini.'
              : description}
          </p>
        </div>
        {!saved && controls}
        <div className="flex flex-wrap gap-2">
          {saved ? (
            <>
              <Button
                type="button"
                disabled={!sheet || Boolean(sheet.cancelled_at)}
                onClick={() => sheet && printAgain(sheet.id)}
              >
                <Printer aria-hidden />
                Cetak ulang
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
        <div className="overflow-x-auto rounded-xl border">
          <article className="print-sheet">
            <header>
              <BrandMark className="print-logo" />
              <div className="print-title">
                <p>WMS FALKA CIAKAR</p>
                <h2>{title}</h2>
                <p>{summary}</p>
              </div>
              <div className="print-meta">
                {sheet ? (
                  <>
                    <p className="print-number">Cetakan no. {sheet.id}</p>
                    <p>Dicetak {printTime(sheet.printed_at)}</p>
                    {sheet.printed_by_name && (
                      <p>oleh {sheet.printed_by_name}</p>
                    )}
                    {reprintedAt && <p>Cetak ulang {printTime(reprintedAt)}</p>}
                    {sheet.cancelled_at && (
                      <p className="font-bold">DIBATALKAN</p>
                    )}
                  </>
                ) : (
                  <p className="font-bold">PRATINJAU, belum ditandai dicetak</p>
                )}
              </div>
            </header>
            {children}
          </article>
        </div>
      )}
      <History sheets={sheets} path={path} unit={unit} />
    </div>
  );
}

/** Dicetak hitam putih pun, terlambat (terisi) dan hari ini (garis) tetap beda. */
export function Deadline({
  status,
  shipBy,
}: {
  status: string | null;
  shipBy: string | null;
}) {
  const { label, date } = deadlineText(status, shipBy);
  return (
    <>
      {label && (
        <p>
          <span className="print-due" data-overdue={status === 'overdue'}>
            {label}
          </span>
        </p>
      )}
      <p>{date}</p>
    </>
  );
}

export function CheckBox() {
  return <span aria-hidden className="print-check" />;
}
