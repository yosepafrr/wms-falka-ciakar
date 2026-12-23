import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';

type Tab = 'cut' | 'sew' | 'sewing' | 'finishing';
type Action = 'cut' | 'start_sewing' | 'finish_sewing' | 'finish';
type BoardRow =
  Awaited<ReturnType<typeof fetchBoard>> extends (infer Row)[] ? Row : never;

const tabs: { value: Tab; label: string }[] = [
  { value: 'cut', label: 'Antrian potong' },
  { value: 'sew', label: 'Antrian jahit' },
  { value: 'sewing', label: 'Sedang dijahit' },
  { value: 'finishing', label: 'Finishing' },
];
const actionMessages: Record<Action, string> = {
  cut: 'Hasil potong dicatat.',
  start_sewing: 'Potongan diserahkan ke penjahit.',
  finish_sewing: 'Jahitan disetor ke finishing.',
  finish: 'Barang selesai finishing dan masuk rak.',
};

async function fetchBoard(signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_production_board')
    .abortSignal(signal);
  if (error) throw new Error('Could not read the production board.');
  return data;
}

function productionError(message: string | undefined) {
  if (message?.includes('enough quantity'))
    return 'Jumlah di tahap ini tidak cukup. Muat ulang halaman lalu periksa angkanya.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses produksi.';
  return 'Catatan produksi gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

function useRecordProduction() {
  const queryClient = useQueryClient();
  return useMutation({
    async mutationFn(value: { sku: string; action: Action; quantity: number }) {
      const { error } = await getSupabaseClient().rpc('record_production', {
        p_sku: value.sku,
        p_action: value.action,
        p_quantity: value.quantity,
      });
      if (error) throw new Error(productionError(error.message));
    },
    async onSuccess(_, value) {
      await Promise.all(
        [
          'production-board',
          'sewing-queue',
          'packing-queue',
          'stock-levels',
          'stock-movements',
          'dashboard-summary',
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      toast.success(actionMessages[value.action]);
    },
    onError(error) {
      toast.error(error.message);
    },
  });
}

/** Satu baris SKU dengan input jumlah dan tombol aksi tahap berikutnya. */
function StageRow({
  row,
  info,
  suggested,
  max,
  action,
  actionLabel,
}: {
  row: BoardRow;
  info: ReactNode;
  suggested: number;
  max?: number;
  action: Action;
  actionLabel: string;
}) {
  const record = useRecordProduction();
  const [quantity, setQuantity] = useState(String(suggested));
  const value = Number(quantity);
  const valid =
    Number.isInteger(value) &&
    value >= 1 &&
    (max === undefined || value <= max);
  const inputId = `qty-${action}-${row.sku}`;

  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <ProductPhoto key={row.image_url} url={row.image_url} />
      <div className="min-w-40 flex-1 space-y-1 wrap-anywhere">
        <p className="font-semibold">{row.display_name}</p>
        <p className="text-sm text-muted-foreground">SKU {row.sku}</p>
        <div className="text-sm">{info}</div>
      </div>
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) record.mutate({ sku: row.sku, action, quantity: value });
        }}
      >
        <div className="space-y-1">
          <Label htmlFor={inputId} className="text-xs">
            Jumlah (pcs)
          </Label>
          <Input
            id={inputId}
            type="number"
            inputMode="numeric"
            min={1}
            max={max}
            step={1}
            className="w-24"
            value={quantity}
            aria-invalid={!valid}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={!valid || record.isPending}>
          {record.isPending ? 'Menyimpan…' : actionLabel}
        </Button>
      </form>
    </li>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function CutMark({
  needed,
  mark,
}: {
  needed: number;
  mark?: { quantity: number; printed_at: string };
}) {
  if (!mark) return null;
  const unprinted = needed - mark.quantity;
  return (
    <span className="block">
      {stockNumber.format(mark.quantity)} pcs sudah dicetak di daftar potong (
      {stockDate.format(new Date(mark.printed_at))} WIB)
      {unprinted > 0 && `, ${stockNumber.format(unprinted)} pcs belum dicetak`}
    </span>
  );
}

function CutQueue({ rows }: { rows: BoardRow[] }) {
  const queue = rows.filter((row) => row.to_cut > 0);
  const marks = useQuery({
    queryKey: ['production-board', 'cutting-marks'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_cutting_marks')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the cutting marks.');
      return new Map(data.map((mark) => [mark.sku, mark]));
    },
    refetchInterval: 15_000,
  });
  if (queue.length === 0)
    return (
      <Empty>
        Tidak ada yang perlu dipotong. Semua pesanan sudah tertutup stok atau
        produksi.
      </Empty>
    );
  return (
    <div className="space-y-3">
      <Button asChild variant="outline">
        <Link to="/wms/cutting-list">
          <Printer aria-hidden />
          Cetak daftar potong
        </Link>
      </Button>
      <ul className="divide-y rounded-2xl border bg-card">
        {queue.map((row) => (
          <StageRow
            key={`${row.sku}-${row.to_cut}`}
            row={row}
            suggested={row.to_cut}
            action="cut"
            actionLabel="Catat potong"
            info={
              <span>
                Perlu dipotong{' '}
                <b className="text-lg tabular-nums">
                  {stockNumber.format(row.to_cut)} pcs
                </b>{' '}
                <span className="text-muted-foreground">
                  dari total pesanan {stockNumber.format(row.demand)} pcs
                </span>
                <CutMark needed={row.to_cut} mark={marks.data?.get(row.sku)} />
              </span>
            }
          />
        ))}
      </ul>
    </div>
  );
}

function SewQueue({ rows }: { rows: BoardRow[] }) {
  const record = useRecordProduction();
  const queue = useQuery({
    queryKey: ['sewing-queue'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_sewing_queue')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the sewing queue.');
      return data;
    },
    refetchInterval: 15_000,
  });
  const surplus = rows.filter((row) => row.surplus_cut > 0);

  return (
    <div className="space-y-4">
      {queue.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat antrian jahit…
        </p>
      )}
      {queue.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Antrian jahit gagal dimuat.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void queue.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {queue.isSuccess && queue.data.length === 0 && (
        <Empty>Belum ada potongan yang menunggu dijahit untuk pesanan.</Empty>
      )}
      {queue.isSuccess && queue.data.length > 0 && (
        <ol className="divide-y rounded-2xl border bg-card">
          {queue.data.map((line, index) => (
            <li
              key={`${line.order_id}-${line.sku}`}
              className="flex flex-wrap items-center gap-3 p-4"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">
                {index + 1}
              </span>
              <ProductPhoto key={line.image_url} url={line.image_url} />
              <div className="min-w-40 flex-1 space-y-0.5 wrap-anywhere">
                <p className="font-semibold">
                  {line.product}{' '}
                  <span className="tabular-nums">
                    ×{stockNumber.format(line.quantity)}
                  </span>
                </p>
                <p className="text-sm text-muted-foreground">
                  SKU {line.sku}
                  {line.variant ? ` · ${line.variant}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  Pesanan {line.external_order_id} · {line.store_name} ·{' '}
                  {stockDate.format(new Date(line.ordered_at))}
                </p>
              </div>
              <Button
                type="button"
                disabled={record.isPending}
                onClick={() =>
                  record.mutate({
                    sku: line.sku,
                    action: 'start_sewing',
                    quantity: line.quantity,
                  })
                }
              >
                Mulai jahit
              </Button>
            </li>
          ))}
        </ol>
      )}
      {surplus.length > 0 && (
        <section aria-labelledby="surplus-heading" className="space-y-2">
          <h2 id="surplus-heading" className="font-semibold">
            Potongan tanpa pesanan
          </h2>
          <p className="text-sm text-muted-foreground">
            Potongan ini tidak lagi dibutuhkan pesanan, misalnya karena pesanan
            batal. Potongan otomatis dipakai bila ada pesanan baru dengan SKU
            yang sama.
          </p>
          <ul className="divide-y rounded-2xl border bg-card">
            {surplus.map((row) => (
              <StageRow
                key={`${row.sku}-${row.surplus_cut}`}
                row={row}
                suggested={row.surplus_cut}
                max={row.cut}
                action="start_sewing"
                actionLabel="Jahit untuk stok"
                info={
                  <span>
                    {stockNumber.format(row.surplus_cut)} pcs potongan tanpa
                    pesanan
                  </span>
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function PoolList({
  rows,
  pick,
  action,
  actionLabel,
  unit,
  empty,
}: {
  rows: BoardRow[];
  pick: (row: BoardRow) => number;
  action: Action;
  actionLabel: string;
  unit: string;
  empty: string;
}) {
  const pool = rows.filter((row) => pick(row) > 0);
  if (pool.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y rounded-2xl border bg-card">
      {pool.map((row) => (
        <StageRow
          key={`${row.sku}-${pick(row)}`}
          row={row}
          suggested={pick(row)}
          max={pick(row)}
          action={action}
          actionLabel={actionLabel}
          info={
            <span>
              <b className="text-lg tabular-nums">
                {stockNumber.format(pick(row))} pcs
              </b>{' '}
              {unit}
            </span>
          }
        />
      ))}
    </ul>
  );
}

export function ProductionPage() {
  const [params, setParams] = useSearchParams();
  const tab =
    tabs.find((option) => option.value === params.get('tab'))?.value ?? 'cut';
  const board = useQuery({
    queryKey: ['production-board'],
    queryFn: ({ signal }) => fetchBoard(signal),
    refetchInterval: 15_000,
  });
  const rows = board.data ?? [];
  const counts: Record<Tab, number> = {
    cut: rows.reduce((total, row) => total + row.to_cut, 0),
    sew: rows.reduce((total, row) => total + row.cut - row.surplus_cut, 0),
    sewing: rows.reduce((total, row) => total + row.sewing, 0),
    finishing: rows.reduce((total, row) => total + row.finishing, 0),
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Produksi</h1>
        <p className="text-sm text-muted-foreground">
          Pesanan yang tidak tertutup stok rak atau finishing otomatis masuk
          antrian. Potong digabung per SKU, jahit mengikuti prioritas pesanan
          terlama, lalu finishing masuk rak.
        </p>
      </div>
      <nav aria-label="Tahap produksi" className="flex flex-wrap gap-2">
        {tabs.map((option) => (
          <Button
            key={option.value}
            type="button"
            variant={tab === option.value ? 'default' : 'outline'}
            aria-pressed={tab === option.value}
            onClick={() => setParams({ tab: option.value }, { replace: true })}
          >
            {option.label}
            {board.isSuccess && (
              <span className="rounded-full bg-background/20 px-2 text-xs tabular-nums">
                {stockNumber.format(counts[option.value])}
              </span>
            )}
          </Button>
        ))}
      </nav>
      {board.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat produksi…
        </p>
      )}
      {board.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Data produksi gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void board.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {board.isSuccess && tab === 'cut' && <CutQueue rows={rows} />}
      {board.isSuccess && tab === 'sew' && <SewQueue rows={rows} />}
      {board.isSuccess && tab === 'sewing' && (
        <PoolList
          rows={rows}
          pick={(row) => row.sewing}
          action="finish_sewing"
          actionLabel="Setor ke finishing"
          unit="sedang dijahit"
          empty="Tidak ada barang yang sedang dijahit."
        />
      )}
      {board.isSuccess && tab === 'finishing' && (
        <PoolList
          rows={rows}
          pick={(row) => row.finishing}
          action="finish"
          actionLabel="Selesai, masuk rak"
          unit="di finishing"
          empty="Tidak ada barang di finishing."
        />
      )}
    </div>
  );
}
