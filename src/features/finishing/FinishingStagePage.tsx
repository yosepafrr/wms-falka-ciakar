import type { ReactNode } from 'react';
import { ClipboardCheck, History, Wrench, type LucideIcon } from 'lucide-react';
import { Navigate, useParams } from 'react-router';
import { PicPageTitle } from '@/features/production/PicHome';
import {
  FinishingList,
  GoodsRow,
  levelKey,
  LevelStatus,
  noSewer,
  useSewerLevels,
} from '@/features/production/ProductionLists';
import { UndoList } from '@/features/production/UndoList';
import { stockNumber } from '@/features/stock/stock-format';
import { HistoryList } from './HistoryList';

/** Barang yang dikembalikan dan belum disetor lagi oleh PIC Hanca. */
function ReworkList() {
  const levels = useSewerLevels('sewing');
  const rows = levels.data?.filter((level) => level.rework > 0) ?? [];
  if (!levels.isSuccess)
    return <LevelStatus levels={levels} empty="Tidak ada barang." />;
  if (rows.length === 0)
    return (
      <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        Tidak ada barang yang sedang diperbaiki.
      </p>
    );
  return (
    <ul className="divide-y rounded-2xl border bg-card">
      {rows.map((level) => (
        <GoodsRow
          key={levelKey(level)}
          item={level}
          info={
            <>
              <b className="text-lg tabular-nums">
                {stockNumber.format(level.rework)} pcs
              </b>{' '}
              diperbaiki {level.sewer_name ?? noSewer.toLowerCase()}
              {level.rework_note && (
                <span className="mt-1 block rounded-md bg-warning px-2 py-1 text-warning-foreground">
                  {level.rework_note}
                </span>
              )}
            </>
          }
        />
      ))}
    </ul>
  );
}

const stages: Record<
  string,
  { title: string; Icon: LucideIcon; description: string; content: ReactNode }
> = {
  check: {
    title: 'Periksa',
    Icon: ClipboardCheck,
    description:
      'Barang yang disetor PIC Hanca dan barang retur. Loloskan ke rak, atau kembalikan ke penjahitnya dengan alasan.',
    content: (
      <div className="space-y-4">
        <FinishingList />
        <UndoList into="rack" />
      </div>
    ),
  },
  rework: {
    title: 'Diperbaiki',
    Icon: Wrench,
    description:
      'Barang yang dikembalikan dan masih di penjahit. Setelah disetor lagi, barangnya muncul di menu Periksa.',
    content: (
      <div className="space-y-4">
        <ReworkList />
        <UndoList into="sewing" />
      </div>
    ),
  },
  history: {
    title: 'Riwayat',
    Icon: History,
    description: '50 pemeriksaan terakhir, dari yang terbaru.',
    content: <HistoryList />,
  },
};

export function FinishingStagePage() {
  const { stage = '' } = useParams();
  const page = Object.hasOwn(stages, stage) ? stages[stage] : undefined;
  if (!page) return <Navigate replace to="/finishing" />;
  return (
    <div data-pic="" className="group/pic space-y-5">
      <PicPageTitle
        Icon={page.Icon}
        title={page.title}
        description={page.description}
      />
      {page.content}
    </div>
  );
}
