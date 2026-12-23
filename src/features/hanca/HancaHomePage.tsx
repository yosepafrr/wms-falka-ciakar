import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, CircleCheck } from 'lucide-react';
import { Link, useOutletContext } from 'react-router';
import { OperationalDate } from '@/app/OperationalDate';
import { Button } from '@/components/ui/button';
import type { Profile } from '@/features/auth/RequireProfile';
import { SignOutButton } from '@/features/auth/SignOutButton';
import {
  BoardStatus,
  useProductionBoard,
  useSewerLevels,
} from '@/features/production/ProductionLists';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { teamQuery } from '@/features/team/team';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utils';

type Deadline =
  Database['public']['Functions']['get_hanca_deadlines']['Returns'][number];

const stageInfo: Record<string, { label: string; to: string }> = {
  cut: { label: 'Belum dipotong', to: '/hanca/cut' },
  sew: { label: 'Belum diserahkan ke penjahit', to: '/hanca/handover' },
  sewing: { label: 'Sedang dijahit', to: '/hanca/submit' },
};

const hour = 3_600_000;

/** Sisa waktu dalam kata, dibulatkan ke bawah agar tidak terkesan lebih longgar. */
function remainingText(shipBy: string, now: number) {
  const left = Date.parse(shipBy) - now;
  const minutes = Math.floor(Math.abs(left) / 60_000);
  const hours = Math.floor(minutes / 60);
  const amount =
    hours >= 24
      ? `${Math.floor(hours / 24)} hari ${hours % 24} jam`
      : hours > 0
        ? `${hours} jam`
        : `${minutes} menit`;
  return left < 0 ? `Lewat ${amount}` : `Sisa ${amount}`;
}

function DeadlineRow({ row, now }: { row: Deadline; now: number }) {
  const stage = stageInfo[row.stage];
  const left = Date.parse(row.ship_by) - now;
  return (
    <li>
      <Link
        to={stage?.to ?? '/hanca/cut'}
        className="flex items-center gap-3 p-4 -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none"
      >
        <span className="min-w-0 flex-1 space-y-1 wrap-anywhere">
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <span
              className={cn(
                'rounded-md px-2 py-0.5 font-semibold',
                left < 24 * hour
                  ? 'bg-danger text-danger-foreground'
                  : 'bg-warning text-warning-foreground',
              )}
            >
              {remainingText(row.ship_by, now)}
            </span>
            <span className="font-medium">{stage?.label}</span>
          </span>
          <span className="block font-semibold">
            {row.product}
            {row.variant ? ` · ${row.variant}` : ''}{' '}
            <span className="tabular-nums">
              ×{stockNumber.format(row.quantity)}
            </span>
          </span>
          {row.sewers && (
            <span className="block text-sm">SKU ini dipegang {row.sewers}</span>
          )}
          <span className="block text-xs text-muted-foreground">
            Batas kirim {stockDate.format(new Date(row.ship_by))} WIB · Pesanan{' '}
            {row.external_order_id} · {row.store_name}
          </span>
        </span>
        <ChevronRight
          aria-hidden
          className="size-5 shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function LoadError({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry: () => unknown;
}) {
  return (
    <div role="alert" className="space-y-3 rounded-xl border bg-card p-4">
      <p className="text-sm text-danger-foreground">{children}</p>
      <Button type="button" variant="outline" onClick={() => void onRetry()}>
        Coba lagi
      </Button>
    </div>
  );
}

function Deadlines() {
  const deadlines = useQuery({
    queryKey: ['production-board', 'hanca-deadlines'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_hanca_deadlines')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the deadlines.');
      return data;
    },
    refetchInterval: 30_000,
  });
  return (
    <Section id="hanca-deadlines" title="Target hari ini">
      <p className="text-sm text-muted-foreground">
        Dahulukan jahitan ini supaya pesanannya tidak batal otomatis. Batas
        kirimnya sudah lewat atau tinggal kurang dari 48 jam.
      </p>
      {deadlines.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat batas kirim…
        </p>
      )}
      {deadlines.isError && (
        <LoadError onRetry={deadlines.refetch}>
          Batas kirim gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
        </LoadError>
      )}
      {deadlines.data?.length === 0 && (
        <p className="flex items-center gap-3 rounded-xl border bg-card p-4 text-sm">
          <CircleCheck
            aria-hidden
            className="size-5 shrink-0 text-success-foreground"
          />
          Tidak ada barang yang mendesak.
        </p>
      )}
      {deadlines.data && deadlines.data.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {deadlines.data.map((row) => (
            <DeadlineRow
              key={`${row.order_id}-${row.sku}-${row.stage}`}
              row={row}
              now={deadlines.dataUpdatedAt}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function StageCounts() {
  const board = useProductionBoard();
  const rows = board.data ?? [];
  const sum = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  const items = [
    { to: '/hanca/cut', label: 'Perlu dipotong', total: sum((r) => r.to_cut) },
    {
      to: '/hanca/handover',
      label: 'Siap diserahkan',
      total: sum((r) => r.cut - r.surplus_cut),
    },
    {
      to: '/hanca/sewing',
      label: 'Sedang dijahit',
      total: sum((r) => r.sewing),
    },
    {
      to: '/hanca/submit',
      label: 'Menunggu diperiksa',
      total: sum((r) => r.finishing),
    },
  ];
  return (
    <Section id="hanca-counts" title="Pekerjaan sekarang">
      <BoardStatus board={board} />
      {board.data && (
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-4">
          {items.map(({ to, label, total }) => (
            <li key={to} className="bg-card">
              <Link
                to={to}
                className="block h-full p-4 -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none"
              >
                <span className="block text-2xl leading-7 font-semibold tabular-nums">
                  {stockNumber.format(total)}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    pcs
                  </span>
                </span>
                <span className="block text-sm">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Rework() {
  const levels = useSewerLevels('sewing');
  const rows = (levels.data ?? []).filter((level) => level.rework > 0);
  if (levels.isError)
    return (
      <LoadError onRetry={levels.refetch}>
        Barang yang perlu diperbaiki gagal dimuat.
      </LoadError>
    );
  if (rows.length === 0) return null;
  return (
    <Section id="hanca-rework" title="Dikembalikan PIC Finishing">
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {rows.map((level) => (
          <li
            key={`${level.sku}-${level.sewer_id}`}
            className="space-y-1 p-4 text-sm wrap-anywhere"
          >
            <p className="text-base font-semibold">
              {level.display_name} ×{stockNumber.format(level.rework)}
            </p>
            <p>{level.rework_note}</p>
            <p className="text-muted-foreground">
              Perlu diperbaiki {level.sewer_name ?? 'penjahitnya'}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function SewerLoad() {
  const team = useQuery({ ...teamQuery, refetchInterval: 30_000 });
  const sewers = (team.data ?? [])
    .filter((member) => member.job === 'sewer' && member.active)
    .sort((a, b) => a.sewing - b.sewing);
  if (team.isError)
    return (
      <LoadError onRetry={team.refetch}>
        Daftar penjahit gagal dimuat.
      </LoadError>
    );
  if (!team.data) return null;
  return (
    <Section id="hanca-sewers" title="Beban penjahit">
      {sewers.length === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          Belum ada penjahit di daftar tim. Minta Owner atau Super Admin
          menambahkannya di menu Tim.
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {sewers.map((sewer) => (
            <li
              key={sewer.id}
              className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 wrap-anywhere"
            >
              <span className="font-medium">{sewer.name}</span>
              <span className="shrink-0 text-sm tabular-nums">
                {sewer.sewing > 0
                  ? `${stockNumber.format(sewer.sewing)} pcs`
                  : 'Tidak memegang barang'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function HancaHomePage() {
  const { display_name: name } = useOutletContext<Profile>();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold wrap-anywhere">
            Halo !! {name}
          </h1>
          <p className="text-sm text-muted-foreground">Akun : PIC HANCA</p>
        </div>
        <OperationalDate />
      </div>
      <Deadlines />
      <StageCounts />
      <Rework />
      <SewerLoad />
      <SignOutButton className="w-full md:hidden" />
    </div>
  );
}
