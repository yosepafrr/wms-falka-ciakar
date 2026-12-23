import { useId, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { Profile } from '@/features/auth/RequireProfile';
import {
  hasFinishingAccess,
  hasManagementAccess,
  hasSewingAccess,
} from '@/features/auth/roles';
import { sewingListQuery } from '@/features/print-lists/sewing-list';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { jobLabels, teamQuery, type Job } from '@/features/team/team';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';

type Tab = 'cut' | 'sew' | 'sewing' | 'finishing';
type Action = 'cut' | 'start_sewing' | 'finish_sewing' | 'finish' | 'rework';
type SewerLevel =
  Database['public']['Functions']['get_sewer_levels']['Returns'][number];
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
  finish: 'Barang lolos pemeriksaan dan masuk rak.',
  rework: 'Barang dikembalikan ke penjahit untuk diperbaiki.',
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
  if (message?.includes('team member'))
    return 'Nama yang dipilih sudah tidak aktif. Muat ulang halaman, lalu pilih yang lain.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses produksi.';
  return 'Catatan produksi gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

function useRecordProduction() {
  const queryClient = useQueryClient();
  return useMutation({
    async mutationFn(value: {
      sku: string;
      action: Action;
      quantity: number;
      workerId?: string;
      note?: string;
    }) {
      const { error } = await getSupabaseClient().rpc('record_production', {
        p_sku: value.sku,
        p_action: value.action,
        p_quantity: value.quantity,
        ...(value.workerId && { p_worker_id: value.workerId }),
        ...(value.note && { p_note: value.note }),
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

/**
 * Jumlah dan tombol untuk memindahkan barang ke tahap berikutnya. Dengan `job`,
 * orang yang mengerjakan harus dipilih dari daftar tim.
 */
function RecordForm({
  sku,
  suggested,
  max,
  action,
  actionLabel,
  job,
  workerId,
}: {
  sku: string;
  suggested: number;
  max?: number;
  action: Action;
  actionLabel: string;
  job?: Job;
  /** Penjahit yang memegang barangnya. */
  workerId?: string | null;
}) {
  const inputId = useId();
  const record = useRecordProduction();
  const team = useQuery({ ...teamQuery, enabled: job !== undefined });
  const [quantity, setQuantity] = useState(String(suggested));
  const [picked, setPicked] = useState('');
  const options = (team.data ?? [])
    .filter((member) => member.job === job && member.active)
    .map((member) => ({ value: member.id, label: member.name }));
  const value = Number(quantity);
  const valid =
    Number.isInteger(value) &&
    value >= 1 &&
    (max === undefined || value <= max);
  const chosen = options.some((option) => option.value === picked);
  const ready = valid && (job === undefined || chosen);

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !record.isPending)
          record.mutate({
            sku,
            action,
            quantity: value,
            workerId: job ? picked : (workerId ?? undefined),
          });
      }}
    >
      {job && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${inputId}-worker`} className="text-xs">
            {jobLabels[job]}
          </Label>
          <Select
            id={`${inputId}-worker`}
            className="w-44"
            value={chosen ? picked : ''}
            placeholder="Pilih nama"
            disabled={options.length === 0}
            options={options}
            onValueChange={setPicked}
          />
        </div>
      )}
      <div className="flex flex-col gap-1">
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
      <Button type="submit" disabled={!ready || record.isPending}>
        {record.isPending ? 'Menyimpan…' : actionLabel}
      </Button>
    </form>
  );
}

/** Satu baris barang dengan foto, keterangan, dan aksinya. */
function GoodsRow({
  item,
  info,
  children,
}: {
  item: { sku: string; display_name: string; image_url: string | null };
  info: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <ProductPhoto key={item.image_url} url={item.image_url} />
      <div className="min-w-40 flex-1 space-y-1 wrap-anywhere">
        <p className="font-semibold">{item.display_name}</p>
        <p className="text-sm text-muted-foreground">SKU {item.sku}</p>
        <div className="text-sm">{info}</div>
      </div>
      {children}
    </li>
  );
}

/** Tanpa nama di daftar tim, hasil potong dan penyerahan tidak bisa dicatat. */
function MissingTeam({ job }: { job: Job }) {
  const { role } = useOutletContext<Profile>();
  const team = useQuery(teamQuery);
  if (team.isError)
    return (
      <div role="alert" className="space-y-3 rounded-xl border bg-card p-4">
        <p className="text-sm text-danger-foreground">
          Daftar {jobLabels[job].toLowerCase()} gagal dimuat.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void team.refetch()}
        >
          Coba lagi
        </Button>
      </div>
    );
  if (
    !team.data ||
    team.data.some((member) => member.job === job && member.active)
  )
    return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-warning p-4 text-sm text-warning-foreground">
      <p className="min-w-48 flex-1">
        Belum ada {jobLabels[job].toLowerCase()} di daftar tim.{' '}
        {hasManagementAccess(role)
          ? 'Tambahkan namanya dulu agar bisa dipilih di sini.'
          : 'Minta Owner atau Super Admin menambahkannya di menu Tim.'}
      </p>
      {hasManagementAccess(role) && (
        <Button asChild variant="outline">
          <Link to="/team">Buka Tim</Link>
        </Button>
      )}
    </div>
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
      <MissingTeam job="cutter" />
      <Button asChild variant="outline">
        <Link to="/wms/cutting-list">
          <Printer aria-hidden />
          Cetak daftar potong
        </Link>
      </Button>
      <ul className="divide-y rounded-2xl border bg-card">
        {queue.map((row) => (
          <GoodsRow
            key={row.sku}
            item={row}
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
          >
            <RecordForm
              key={row.to_cut}
              sku={row.sku}
              suggested={row.to_cut}
              action="cut"
              actionLabel="Catat potong"
              job="cutter"
            />
          </GoodsRow>
        ))}
      </ul>
    </div>
  );
}

type SewLine = { order_id: string; sku: string; quantity: number };

function SewQueue({ rows }: { rows: BoardRow[] }) {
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
  const unprinted = useQuery({ ...sewingListQuery, refetchInterval: 15_000 });
  const surplus = rows.filter((row) => row.surplus_cut > 0);
  /** Undefined selama daftar yang belum dicetak belum termuat. */
  const printedQuantity = (line: SewLine) =>
    unprinted.data &&
    line.quantity -
      (unprinted.data.find(
        (row) => row.order_id === line.order_id && row.sku === line.sku,
      )?.quantity ?? 0);

  return (
    <div className="space-y-4">
      {(surplus.length > 0 || Boolean(queue.data?.length)) && (
        <MissingTeam job="sewer" />
      )}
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
        <Button asChild variant="outline">
          <Link to="/wms/sewing-list">
            <Printer aria-hidden />
            Cetak daftar jahit
          </Link>
        </Button>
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
                <SewMark line={line} printed={printedQuantity(line)} />
              </div>
              <RecordForm
                key={line.quantity}
                sku={line.sku}
                suggested={line.quantity}
                max={line.quantity}
                action="start_sewing"
                actionLabel="Serahkan"
                job="sewer"
              />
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
              <GoodsRow
                key={row.sku}
                item={row}
                info={
                  <span>
                    {stockNumber.format(row.surplus_cut)} pcs potongan tanpa
                    pesanan
                  </span>
                }
              >
                <RecordForm
                  key={row.surplus_cut}
                  sku={row.sku}
                  suggested={row.surplus_cut}
                  max={row.cut}
                  action="start_sewing"
                  actionLabel="Jahit untuk stok"
                  job="sewer"
                />
              </GoodsRow>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function SewMark({ line, printed }: { line: SewLine; printed?: number }) {
  if (!printed || printed < 1) return null;
  return (
    <p className="text-sm">
      {printed >= line.quantity
        ? 'Sudah dicetak di daftar jahit'
        : `${stockNumber.format(printed)} dari ${stockNumber.format(line.quantity)} pcs sudah dicetak di daftar jahit`}
    </p>
  );
}

/** Barang di tahap jahit atau finishing, dirinci per penjahit. */
function useSewerLevels(stage: SewerLevel['stage']) {
  return useQuery({
    queryKey: ['production-board', 'sewer-levels'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_sewer_levels')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the sewer details.');
      return data;
    },
    select: (rows) => rows.filter((row) => row.stage === stage),
    refetchInterval: 15_000,
  });
}

const levelKey = (level: SewerLevel) =>
  `${level.sku}-${level.sewer_id}-${level.quantity}`;
/** Barang yang diserahkan sebelum daftar tim ada tidak punya nama penjahit. */
const noSewer = 'Penjahit belum dicatat';

function LevelStatus({
  levels,
  empty,
}: {
  levels: ReturnType<typeof useSewerLevels>;
  empty: string;
}) {
  if (levels.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Memuat barang…
      </p>
    );
  if (levels.isError)
    return (
      <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
        <p className="text-sm text-danger-foreground">
          Rincian per penjahit gagal dimuat.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void levels.refetch()}
        >
          Coba lagi
        </Button>
      </div>
    );
  return levels.data.length === 0 ? <Empty>{empty}</Empty> : null;
}

function SewingList() {
  const levels = useSewerLevels('sewing');
  const sewers = new Map<string | null, SewerLevel[]>();
  for (const level of levels.data ?? [])
    sewers.set(level.sewer_id, [...(sewers.get(level.sewer_id) ?? []), level]);

  return (
    <div className="space-y-4">
      <LevelStatus
        levels={levels}
        empty="Tidak ada barang yang sedang dijahit."
      />
      {[...sewers].map(([sewerId, rows]) => (
        <section
          key={sewerId}
          aria-labelledby={`sewer-${sewerId}`}
          className="rounded-2xl border bg-card"
        >
          <h2
            id={`sewer-${sewerId}`}
            className="flex flex-wrap items-baseline justify-between gap-x-3 border-b p-4 font-semibold wrap-anywhere"
          >
            {rows[0]?.sewer_name ?? noSewer}
            <span className="text-sm font-normal text-muted-foreground tabular-nums">
              {stockNumber.format(
                rows.reduce((total, row) => total + row.quantity, 0),
              )}{' '}
              pcs
            </span>
          </h2>
          <ul className="divide-y">
            {rows.map((level) => (
              <GoodsRow
                key={levelKey(level)}
                item={level}
                info={
                  <>
                    <b className="text-lg tabular-nums">
                      {stockNumber.format(level.quantity)} pcs
                    </b>{' '}
                    sedang dijahit
                    {level.rework > 0 && (
                      <span className="mt-1 block rounded-md bg-warning px-2 py-1 text-warning-foreground">
                        {stockNumber.format(level.rework)} pcs perlu diperbaiki:{' '}
                        {level.rework_note}
                      </span>
                    )}
                  </>
                }
              >
                <RecordForm
                  sku={level.sku}
                  suggested={level.quantity}
                  max={level.quantity}
                  action="finish_sewing"
                  actionLabel="Setor ke finishing"
                  workerId={level.sewer_id}
                />
              </GoodsRow>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ReworkForm({
  level,
  onClose,
}: {
  level: SewerLevel;
  onClose: () => void;
}) {
  const id = useId();
  const record = useRecordProduction();
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const value = Number(quantity);
  const validQuantity =
    Number.isInteger(value) && value >= 1 && value <= level.quantity;
  const ready = validQuantity && note.trim().length >= 3;

  return (
    <form
      className="w-full space-y-3 rounded-xl border bg-muted p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !record.isPending)
          record.mutate(
            {
              sku: level.sku,
              action: 'rework',
              quantity: value,
              workerId: level.sewer_id ?? undefined,
              note: note.trim(),
            },
            { onSuccess: onClose },
          );
      }}
    >
      <p className="text-sm">
        Barang kembali ke Sedang dijahit atas nama{' '}
        <b>{level.sewer_name ?? noSewer.toLowerCase()}</b>.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-quantity`} className="text-xs">
            Jumlah (pcs)
          </Label>
          <Input
            id={`${id}-quantity`}
            type="number"
            inputMode="numeric"
            min={1}
            max={level.quantity}
            className="w-24"
            value={quantity}
            aria-invalid={!validQuantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>
        <div className="min-w-48 flex-1 space-y-1">
          <Label htmlFor={`${id}-note`} className="text-xs">
            Yang perlu diperbaiki
          </Label>
          <Input
            id={`${id}-note`}
            maxLength={200}
            placeholder="Contoh: kancing lepas"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready || record.isPending}>
          {record.isPending ? 'Menyimpan…' : 'Kembalikan ke penjahit'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={record.isPending}
          onClick={onClose}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}

function FinishingRow({ level }: { level: SewerLevel }) {
  const [reworking, setReworking] = useState(false);
  return (
    <GoodsRow
      item={level}
      info={
        <>
          <b className="text-lg tabular-nums">
            {stockNumber.format(level.quantity)} pcs
          </b>{' '}
          dijahit oleh {level.sewer_name ?? 'penjahit yang belum dicatat'}
        </>
      }
    >
      {reworking ? (
        <ReworkForm level={level} onClose={() => setReworking(false)} />
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <RecordForm
            sku={level.sku}
            suggested={level.quantity}
            max={level.quantity}
            action="finish"
            actionLabel="Lolos, masuk rak"
            workerId={level.sewer_id}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => setReworking(true)}
          >
            Perlu diperbaiki
          </Button>
        </div>
      )}
    </GoodsRow>
  );
}

function FinishingList() {
  const levels = useSewerLevels('finishing');
  return (
    <>
      <LevelStatus levels={levels} empty="Tidak ada barang di finishing." />
      {levels.data && levels.data.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {levels.data.map((level) => (
            <FinishingRow key={levelKey(level)} level={level} />
          ))}
        </ul>
      )}
    </>
  );
}

export function ProductionPage() {
  const { role } = useOutletContext<Profile>();
  const [params, setParams] = useSearchParams();
  const allowedTabs = tabs.filter(({ value }) =>
    value === 'finishing' ? hasFinishingAccess(role) : hasSewingAccess(role),
  );
  const tab =
    allowedTabs.find((option) => option.value === params.get('tab'))?.value ??
    allowedTabs[0]?.value;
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
        {allowedTabs.map((option) => (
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
      {board.isSuccess && tab === 'sewing' && <SewingList />}
      {board.isSuccess && tab === 'finishing' && <FinishingList />}
    </div>
  );
}
