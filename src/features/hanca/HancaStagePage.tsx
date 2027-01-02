import type { ReactNode } from 'react';
import {
  HandHelping,
  Scissors,
  ShoppingBasket,
  type LucideIcon,
} from 'lucide-react';
import { Navigate, useParams } from 'react-router';
import { SewingMachine } from '@/components/icons/SewingMachine';
import { PicPageTitle } from '@/features/production/PicHome';
import {
  BoardStatus,
  CutQueue,
  GoodsRow,
  levelKey,
  noSewer,
  SewingList,
  SewQueue,
  useProductionBoard,
  useSewerLevels,
  type BoardRow,
} from '@/features/production/ProductionLists';
import { UndoList } from '@/features/production/UndoList';
import { stockNumber } from '@/features/stock/stock-format';

/** Barang yang sudah disetor, tetapi belum diputuskan PIC Finishing. */
function WaitingFinishing() {
  const levels = useSewerLevels('finishing');
  if (!levels.data || levels.data.length === 0) return null;
  return (
    <section aria-labelledby="waiting-finishing" className="space-y-2">
      <h2 id="waiting-finishing" className="font-semibold">
        Menunggu diperiksa PIC Finishing
      </h2>
      <ul className="divide-y rounded-2xl border bg-card">
        {levels.data.map((level) => (
          <GoodsRow
            key={levelKey(level)}
            item={level}
            info={
              <>
                <b className="text-lg tabular-nums">
                  {stockNumber.format(level.quantity)} pcs
                </b>{' '}
                dari {level.sewer_name ?? noSewer.toLowerCase()}
              </>
            }
          />
        ))}
      </ul>
    </section>
  );
}

const stages: Record<
  string,
  {
    title: string;
    Icon: LucideIcon;
    description: string;
    content: (rows: BoardRow[]) => ReactNode;
  }
> = {
  cut: {
    title: 'Potong',
    Icon: Scissors,
    description:
      'Barang yang perlu dipotong. Catat jumlahnya setelah selesai dipotong.',
    content: (rows) => <CutQueue rows={rows} />,
  },
  handover: {
    title: 'Hanca',
    Icon: ShoppingBasket,
    description:
      'Potongan yang siap diserahkan, urut dari pesanan yang didahulukan. Pilih penjahitnya, lalu tekan Serahkan.',
    content: (rows) => <SewQueue rows={rows} />,
  },
  sewing: {
    title: 'Jahit',
    Icon: SewingMachine,
    description:
      'Barang yang sedang dipegang tiap penjahit. Kalau sudah selesai, catat di menu Setor.',
    content: () => (
      <div className="space-y-4">
        <SewingList submit={false} />
        <UndoList into="sewing" />
      </div>
    ),
  },
  submit: {
    title: 'Setor ke PIC Finishing',
    Icon: HandHelping,
    description:
      'Terima jahitan dari penjahit, lalu serahkan ke PIC Finishing untuk diperiksa.',
    content: () => (
      <div className="space-y-6">
        <SewingList />
        <WaitingFinishing />
        <UndoList into="finishing" />
      </div>
    ),
  },
};

export function HancaStagePage() {
  const { stage = '' } = useParams();
  const board = useProductionBoard();
  const page = Object.hasOwn(stages, stage) ? stages[stage] : undefined;
  if (!page) return <Navigate replace to="/hanca" />;

  return (
    <div data-pic="" className="group/pic space-y-5">
      <PicPageTitle
        Icon={page.Icon}
        title={page.title}
        description={page.description}
      />
      <BoardStatus board={board} />
      {board.data && page.content(board.data)}
    </div>
  );
}
