import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleCheck, TriangleAlert, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { platformName } from '@/features/packing/packing-format';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  claimedItems,
  claimReason,
  readReturnCases,
  readSellerReturnCases,
  returnError,
  useInvalidateReturns,
  type CaseBucket,
  type ReturnCase,
} from './returns';

const pageSize = 20;
const dayLength = 86_400_000;

const emptyTexts: Record<CaseBucket, string> = {
  missing: 'Tidak ada paket retur yang perlu dicari.',
  transit: 'Tidak ada paket retur yang sedang di perjalanan.',
  request: 'Tidak ada retur yang menunggu dikirim pembeli.',
  closed: 'Belum ada kasus yang ditutup.',
};

function problemText(entry: ReturnCase, now: number, forSeller: boolean) {
  const days = entry.shipped_at
    ? Math.floor((now - Date.parse(entry.shipped_at)) / dayLength)
    : 0;
  switch (entry.problem) {
    case 'short':
      return {
        title: `Kurang ${stockNumber.format(entry.short_quantity)} pcs`,
        advice:
          'Paketnya sudah dibuka, tetapi isinya tidak lengkap. Laporkan kekurangannya di Seller Center.',
      };
    case 'lost':
      return {
        title:
          entry.logistics_status === 'LOGISTICS_DELIVERY_FAILED'
            ? 'Kurir gagal mengantar'
            : 'Kurir menyatakan paket hilang',
        advice: 'Ajukan ganti rugi di Seller Center.',
      };
    case 'not_scanned':
      return {
        title: 'Tercatat sampai, tetapi belum diterima',
        advice: forSeller
          ? 'Gudang belum menerima paketnya. Tanyakan ke gudang. Kalau tidak ada, minta bukti serah terima ke kurir, lalu laporkan di Seller Center.'
          : 'Cari paketnya di gudang. Kalau tidak ada, minta bukti serah terima ke kurir, lalu laporkan di Seller Center.',
      };
    case 'deadline':
      return {
        title: 'Batas tanggapan hampir habis',
        advice:
          'Barangnya belum sampai. Tanggapi retur ini di Seller Center sebelum batasnya lewat.',
      };
    case 'overdue':
      return {
        title: `${stockNumber.format(days)} hari belum kembali`,
        advice:
          entry.stage === 'sent_back'
            ? forSeller
              ? 'Tanyakan ke gudang apakah paketnya sudah dikirim. Kalau sudah, tanyakan posisinya ke kurir.'
              : 'Kalau paketnya masih di gudang, batalkan packing-nya di Antrian Packing. Kalau sudah dikirim, tanyakan ke kurir.'
            : 'Tanyakan posisinya ke kurir, lalu laporkan di Seller Center kalau paketnya tidak ditemukan.',
      };
    default:
      return null;
  }
}

function position(entry: ReturnCase) {
  const since = `${stockDate.format(new Date(entry.stage_since))} WIB`;
  switch (entry.stage) {
    case 'sent_back':
      return `Batal atau dikembalikan sejak ${since}`;
    case 'delivered':
      return `Menurut marketplace sampai ${since}`;
    case 'refunded':
      return `Uang pembeli sudah dikembalikan ${since}`;
    case 'lost':
      return `Dilaporkan kurir ${since}`;
    case 'request':
      return `Diajukan ${stockDate.format(new Date(entry.requested_at))} WIB`;
    default:
      return entry.shipped_at
        ? `Dikirim balik ${stockDate.format(new Date(entry.shipped_at))} WIB`
        : null;
  }
}

function useCaseAction(entry: ReturnCase, success: string) {
  const invalidate = useInvalidateReturns();
  return useMutation({
    async mutationFn(note: string | null) {
      const target = {
        p_marketplace_return_id: entry.marketplace_return_id,
        p_order_id: entry.order_id,
      };
      const client = getSupabaseClient();
      const { error } =
        note === null
          ? await client.rpc('reopen_return_case', target)
          : await client.rpc('close_return_case', { ...target, p_note: note });
      if (error) throw new Error(returnError(error.message));
    },
    async onSuccess() {
      toast.success(success);
      await invalidate();
    },
  });
}

function CloseCase({ entry }: { entry: ReturnCase }) {
  const noteId = useId();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const close = useCaseAction(entry, 'Kasus ditutup.');

  if (!asking)
    return (
      <Button type="button" variant="outline" onClick={() => setAsking(true)}>
        <CircleCheck aria-hidden />
        Tutup kasus
      </Button>
    );
  function submit(event: FormEvent) {
    event.preventDefault();
    close.mutate(note.trim());
  }
  return (
    <form
      onSubmit={submit}
      className="w-full space-y-3 rounded-xl border bg-muted p-3"
    >
      <div className="space-y-1">
        <Label htmlFor={noteId}>Hasil akhirnya</Label>
        <Input
          id={noteId}
          value={note}
          maxLength={200}
          disabled={close.isPending}
          placeholder="Contoh: ganti rugi sudah dibayar kurir"
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {close.isError && (
        <p role="alert" className="text-sm font-medium text-danger-foreground">
          {close.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={note.trim().length < 3 || close.isPending}
        >
          {close.isPending ? 'Menutup…' : 'Tutup kasus'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={close.isPending}
          onClick={() => setAsking(false)}
        >
          Tidak jadi
        </Button>
      </div>
    </form>
  );
}

function ReopenCase({ entry }: { entry: ReturnCase }) {
  const reopen = useCaseAction(entry, 'Kasus dibuka lagi.');
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        disabled={reopen.isPending}
        onClick={() => reopen.mutate(null)}
      >
        <Undo2 aria-hidden />
        {reopen.isPending ? 'Membuka…' : 'Buka lagi'}
      </Button>
      {reopen.isError && (
        <p role="alert" className="text-sm text-danger-foreground">
          {reopen.error.message}
        </p>
      )}
    </div>
  );
}

function CaseRow({
  entry,
  now,
  forSeller,
}: {
  entry: ReturnCase;
  now: number;
  forSeller: boolean;
}) {
  const problem = entry.closed_at ? null : problemText(entry, now, forSeller);
  return (
    <li className="flex flex-wrap items-start gap-3 p-4">
      <div className="min-w-56 flex-1 space-y-2 wrap-anywhere">
        {problem && (
          <p>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-danger px-2 py-0.5 text-sm font-semibold text-danger-foreground">
              <TriangleAlert aria-hidden className="size-4 shrink-0" />
              {problem.title}
            </span>
          </p>
        )}
        <div>
          <p className="font-semibold">
            {entry.tracking_number
              ? `${entry.stage === 'sent_back' ? 'Resi kirim' : 'Resi retur'} ${entry.tracking_number}`
              : entry.stage === 'request'
                ? 'Resi retur belum ada'
                : 'Resi retur tidak tersedia'}
          </p>
          <p className="text-sm text-muted-foreground">
            Pesanan {entry.external_order_id} · {platformName(entry.platform)} ·{' '}
            {entry.store_name}
            {entry.carrier && ` · ${entry.carrier}`}
          </p>
        </div>
        <p className="text-sm">
          {claimedItems(entry.items, forSeller)}
          {entry.reason && (
            <span className="text-muted-foreground">
              {' '}
              ({claimReason(entry.reason)})
            </span>
          )}
        </p>
        {problem && <p className="text-sm">{problem.advice}</p>}
        <p className="text-xs text-muted-foreground">
          {position(entry)}
          {entry.respond_by &&
            !entry.closed_at &&
            Date.parse(entry.respond_by) > now &&
            ` · Batas tanggapan ${stockDate.format(new Date(entry.respond_by))} WIB`}
        </p>
        {entry.closed_at && (
          <p className="text-sm">
            <span className="font-semibold">{entry.closure_note}</span>
            <span className="block text-xs text-muted-foreground">
              Ditutup {stockDate.format(new Date(entry.closed_at))} WIB oleh{' '}
              {entry.closed_by_name ?? 'Pengguna WMS'}
            </span>
          </p>
        )}
      </div>
      {forSeller ? null : entry.closed_at ? (
        <ReopenCase entry={entry} />
      ) : (
        entry.stage !== 'request' && <CloseCase entry={entry} />
      )}
    </li>
  );
}

/** Peringatan bila datanya tidak lengkap, agar daftar kosong tidak menyesatkan. */
export function ReturnSyncNotice({ forSeller }: { forSeller: boolean }) {
  const status = useQuery({
    queryKey: ['return-cases', 'sync', forSeller],
    async queryFn({ signal }) {
      if (forSeller) {
        const { data, error } = await getSupabaseClient()
          .rpc('get_seller_return_sync_status')
          .abortSignal(signal);
        if (error) throw new Error('Could not read the return sync status.');
        // Rincian galatnya hanya untuk gudang.
        return data.map(({ failed, ...store }) => ({
          ...store,
          last_error: failed ? 'failed' : null,
        }));
      }
      const { data, error } = await getSupabaseClient()
        .rpc('get_return_sync_status')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the return sync status.');
      return data;
    },
    refetchInterval: 60_000,
  });
  if (!status.data || status.data.length === 0) return null;
  const messages = status.data.flatMap((store) => {
    const name = `${store.store_name} (${platformName(store.platform)})`;
    if (!store.enabled)
      return `${name}: pengambilan data retur belum dinyalakan.`;
    if (store.last_error === 'provider_rejected')
      return `${name}: marketplace menolak permintaan data retur. Izin retur di aplikasi mungkin belum aktif.`;
    if (store.last_error)
      return `${name}: data retur terakhir gagal diambil dan akan dicoba lagi.`;
    if (!store.last_success_at)
      return `${name}: data retur sedang diambil pertama kali.`;
    return [];
  });
  const times = status.data.flatMap((store) => store.last_success_at ?? []);
  return (
    <div className="space-y-2">
      {messages.length > 0 && (
        <div className="space-y-1 rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground wrap-anywhere">
          <p className="font-semibold">Daftar ini belum lengkap</p>
          <ul className="space-y-1">
            {messages.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {times.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Data marketplace terakhir diambil{' '}
          {stockDate.format(new Date(times.sort()[0]))} WIB, diperbarui setiap
          jam.
        </p>
      )}
    </div>
  );
}

export function ReturnCases({
  bucket,
  forSeller,
}: {
  bucket: CaseBucket;
  forSeller: boolean;
}) {
  const [page, setPage] = useState(0);
  const cases = useQuery({
    queryKey: ['return-cases', 'list', forSeller, bucket, page],
    queryFn: ({ signal }) =>
      (forSeller ? readSellerReturnCases : readReturnCases)(
        bucket,
        page * pageSize,
        signal,
      ),
    refetchInterval: 60_000,
  });
  const rows = cases.data?.slice(0, pageSize) ?? [];
  const hasNext = (cases.data?.length ?? 0) > pageSize;

  if (cases.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Memuat daftar retur…
      </p>
    );
  if (cases.isError)
    return (
      <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
        <p className="text-sm text-danger-foreground">
          Daftar retur gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void cases.refetch()}
        >
          Coba lagi
        </Button>
      </div>
    );
  return (
    <>
      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {page === 0 ? emptyTexts[bucket] : 'Tidak ada data lagi.'}
        </p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.map((entry) => (
            <CaseRow
              key={entry.marketplace_return_id ?? entry.order_id}
              entry={entry}
              now={cases.dataUpdatedAt}
              forSeller={forSeller}
            />
          ))}
        </ul>
      )}
      {(page > 0 || hasNext) && (
        <nav aria-label="Halaman daftar retur" className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Sebelumnya
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!hasNext}
            onClick={() => setPage(page + 1)}
          >
            Berikutnya
          </Button>
        </nav>
      )}
    </>
  );
}
