import { useQuery } from '@tanstack/react-query';
import { HandHelping, Scissors, ShoppingBasket } from 'lucide-react';
import { SewingMachine } from '@/components/icons/SewingMachine';
import {
  LoadError,
  PicHome,
  Section,
  TodayTarget,
  WorkCounts,
  type DeadlineStages,
} from '@/features/production/PicHome';
import {
  BoardStatus,
  useProductionBoard,
  useSewerLevels,
} from '@/features/production/ProductionLists';
import { useCutRequests } from '@/features/production/production-records';
import { stockNumber } from '@/features/stock/stock-format';
import { teamQuery } from '@/features/team/team';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

const stageInfo: DeadlineStages = {
  cut: { label: 'Belum dipotong', to: '/hanca/cut' },
  sew: { label: 'Belum diserahkan ke penjahit', to: '/hanca/handover' },
  sewing: {
    label: 'Sedang dijahit',
    to: '/hanca/submit',
    sewers: 'SKU ini dipegang',
  },
};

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
    <TodayTarget deadlines={deadlines} stages={stageInfo}>
      Dahulukan jahitan ini supaya pesanannya tidak batal otomatis. Batas
      kirimnya sudah lewat atau tinggal kurang dari 48 jam.
    </TodayTarget>
  );
}

function StageCounts() {
  const board = useProductionBoard();
  const requests = useCutRequests();
  const rows = board.data ?? [];
  const sum = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  const items = [
    {
      to: '/hanca/cut',
      label: 'Perlu dipotong',
      total:
        sum((r) => r.to_cut) +
        (requests.data ?? []).reduce((total, row) => total + row.remaining, 0),
      Icon: Scissors,
    },
    {
      to: '/hanca/handover',
      label: 'Siap diserahkan',
      total: sum((r) => r.cut - r.surplus_cut),
      Icon: ShoppingBasket,
    },
    {
      to: '/hanca/sewing',
      label: 'Sedang dijahit',
      total: sum((r) => r.sewing),
      Icon: SewingMachine,
    },
    {
      to: '/hanca/submit',
      label: 'Menunggu diperiksa',
      total: sum((r) => r.finishing),
      Icon: HandHelping,
    },
  ];
  return (
    <Section id="hanca-counts" title="Pekerjaan sekarang">
      <BoardStatus board={board} />
      {board.data && <WorkCounts items={items} />}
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
              {level.sku} ×{stockNumber.format(level.rework)}
            </p>
            <p className="text-warning-foreground">
              <span className="rounded-md bg-warning box-decoration-clone px-2 py-0.5">
                {level.rework_note}
              </span>
            </p>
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
              <span
                className={cn(
                  'shrink-0 text-sm tabular-nums',
                  sewer.sewing > 0
                    ? 'font-semibold text-primary'
                    : 'text-muted-foreground',
                )}
              >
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
  return (
    <PicHome account="PIC HANCA">
      <Deadlines />
      <StageCounts />
      <Rework />
      <SewerLoad />
    </PicHome>
  );
}
