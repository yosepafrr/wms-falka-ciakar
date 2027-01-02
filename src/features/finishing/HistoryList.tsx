import { useQuery } from '@tanstack/react-query';
import { LoadError } from '@/features/production/PicHome';
import { GoodsRow } from '@/features/production/ProductionLists';
import { CancelButton } from '@/features/production/UndoList';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

/** 50 hasil pemeriksaan terbaru, atau sebagian lewat `limit`. */
export function HistoryList({ limit }: { limit?: number }) {
  const history = useQuery({
    queryKey: ['production-board', 'finishing-history'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_finishing_history')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the finishing history.');
      return data;
    },
    refetchInterval: 30_000,
  });

  if (history.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Memuat riwayat…
      </p>
    );
  if (history.isError)
    return (
      <LoadError onRetry={history.refetch}>
        Riwayat gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
      </LoadError>
    );
  if (history.data.length === 0)
    return (
      <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        Belum ada barang yang diperiksa.
      </p>
    );
  return (
    <ul className="divide-y rounded-2xl border bg-card">
      {history.data.slice(0, limit).map((row) => (
        <GoodsRow
          key={row.id}
          item={row}
          info={
            <span className="block space-y-1 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'rounded-md px-2 py-0.5 font-semibold',
                    row.passed
                      ? 'bg-success text-success-foreground'
                      : 'bg-warning text-warning-foreground',
                  )}
                >
                  {row.passed ? 'Lolos' : 'Dikembalikan'}
                </span>
                <span className="tabular-nums">
                  {stockNumber.format(row.quantity)} pcs
                  {row.sewer_name && ` dari ${row.sewer_name}`}
                </span>
              </span>
              {row.note && <span className="block">{row.note}</span>}
              <span className="block text-xs text-muted-foreground">
                {stockDate.format(new Date(row.recorded_at))} WIB
                {row.recorded_by_name && ` · ${row.recorded_by_name}`}
              </span>
            </span>
          }
        >
          <CancelButton id={row.id} back="Finishing" />
        </GoodsRow>
      ))}
    </ul>
  );
}
