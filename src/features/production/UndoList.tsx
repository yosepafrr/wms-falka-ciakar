import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { LoadError } from './PicHome';
import { useCancelProduction } from './production-records';

type Into = 'cut' | 'sewing' | 'finishing' | 'rack';

const titles: Record<Into, string> = {
  cut: 'Baru dipotong',
  sewing: 'Baru masuk jahit',
  finishing: 'Baru disetor ke finishing',
  rack: 'Baru masuk rak',
};
const previous = {
  cut: 'Antrian jahit',
  sewing: 'Sedang dijahit',
  finishing: 'Finishing',
};

/** Tombol dua langkah agar catatan tidak batal karena salah sentuh. */
export function CancelButton({
  id,
  back,
  manual = false,
}: {
  id: string;
  back: string;
  /** Hanca manual tidak punya tahap asal, jadi catatannya dihapus. */
  manual?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const cancel = useCancelProduction();
  if (!confirming)
    return (
      <Button
        type="button"
        variant="outline"
        onClick={() => setConfirming(true)}
      >
        <Undo2 aria-hidden />
        Batalkan
      </Button>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm">
        {manual ? 'Batalkan hanca manual ini?' : `Kembalikan ke ${back}?`}
      </span>
      <Button
        type="button"
        disabled={cancel.isPending}
        onClick={() =>
          cancel.mutate(
            { id, manual },
            { onSettled: () => setConfirming(false) },
          )
        }
      >
        {cancel.isPending ? 'Membatalkan…' : 'Ya, batalkan'}
      </Button>
      <Button
        type="button"
        variant="ghost"
        disabled={cancel.isPending}
        onClick={() => setConfirming(false)}
      >
        Tidak
      </Button>
    </div>
  );
}

/** 20 catatan terbaru yang membawa barang ke satu tahap, untuk dibatalkan. */
export function UndoList({ into }: { into: Into }) {
  const history = useQuery({
    queryKey: ['production-board', 'history', into],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_production_history', { p_into: into })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the production history.');
      return data;
    },
    refetchInterval: 30_000,
  });
  if (history.isError)
    return (
      <LoadError onRetry={history.refetch}>
        Riwayat gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
      </LoadError>
    );
  if (!history.data?.length) return null;

  return (
    <details className="rounded-2xl border bg-card">
      <summary className="cursor-pointer p-4 font-semibold">
        {titles[into]} ({history.data.length})
      </summary>
      <ul className="divide-y border-t">
        {history.data.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-40 flex-1 space-y-1 wrap-anywhere">
              <p className="font-semibold">
                {row.sku}{' '}
                <span className="tabular-nums">
                  ×{stockNumber.format(row.quantity)}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {stockDate.format(new Date(row.recorded_at))} WIB
                {row.manual_handover && ' · Hanca manual'}
                {row.worker_name && ` · ${row.worker_name}`}
                {row.recorded_by_name && ` · dicatat ${row.recorded_by_name}`}
              </p>
            </div>
            <CancelButton
              id={row.id}
              manual={row.manual_handover}
              back={
                row.from_stage ? previous[row.from_stage] : 'Antrian potong'
              }
            />
          </li>
        ))}
      </ul>
    </details>
  );
}
