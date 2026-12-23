import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { ReceiveReturn } from './ReceiveReturn';
import { ReturnList } from './ReturnList';
import { ReturnCases, ReturnSyncNotice } from './ReturnCases';
import { caseBuckets, readReturns, type CaseBucket } from './returns';

const pageSize = 20;

type View = CaseBucket | 'received';
const views: { key: View; label: string }[] = [
  ...caseBuckets.slice(0, 3),
  { key: 'received', label: 'Sudah diterima' },
  ...caseBuckets.slice(3),
];

function ReceivedReturns() {
  const [page, setPage] = useState(0);
  const history = useQuery({
    queryKey: ['order-returns', page],
    queryFn: ({ signal }) => readReturns({ offset: page * pageSize }, signal),
  });
  const rows = history.data?.slice(0, pageSize) ?? [];
  const hasNext = (history.data?.length ?? 0) > pageSize;

  return (
    <>
      {history.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat riwayat…
        </p>
      )}
      {history.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Riwayat retur gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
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
      {history.isSuccess && rows.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {page === 0
            ? 'Belum ada barang retur yang diterima.'
            : 'Tidak ada riwayat lagi.'}
        </p>
      )}
      {rows.length > 0 && <ReturnList entries={rows} withOrder />}
      {(page > 0 || hasNext) && (
        <nav aria-label="Halaman riwayat retur" className="flex gap-2">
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

export function ReturnsPage() {
  const [view, setView] = useState<View>('missing');
  const counts = useQuery({
    queryKey: ['return-cases', 'counts'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_return_case_counts')
        .abortSignal(signal)
        .single();
      if (error) throw new Error('Could not read the return counts.');
      return data;
    },
    refetchInterval: 60_000,
  });

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Retur</h1>
        <p className="text-sm text-muted-foreground">
          Scan paket yang kembali untuk memeriksa isinya, dan pantau paket yang
          belum sampai ke gudang.
        </p>
      </div>
      <ReceiveReturn />
      <section aria-labelledby="return-watch" className="space-y-3">
        <h2 id="return-watch" className="text-lg font-semibold">
          Pantauan retur
        </h2>
        <ReturnSyncNotice />
        <div
          role="group"
          aria-label="Saring retur"
          className="flex flex-wrap gap-2"
        >
          {views.map(({ key, label }) => (
            <Button
              key={key}
              type="button"
              variant="outline"
              aria-pressed={view === key}
              className={cn(
                view === key &&
                  'border-primary bg-accent text-accent-foreground ring-1 ring-primary',
              )}
              onClick={() => setView(key)}
            >
              {label}
              {key !== 'received' &&
                counts.data &&
                ` (${stockNumber.format(counts.data[key])})`}
            </Button>
          ))}
        </div>
        {view === 'received' ? (
          <ReceivedReturns />
        ) : (
          <ReturnCases key={view} bucket={view} />
        )}
      </section>
    </div>
  );
}
