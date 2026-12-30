import { Navigate, useOutletContext, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import type { Profile } from '@/features/auth/RequireProfile';
import { hasFinishingAccess, hasSewingAccess } from '@/features/auth/roles';
import { stockNumber } from '@/features/stock/stock-format';
import {
  BoardStatus,
  CutQueue,
  FinishingList,
  SewingList,
  SewQueue,
  useProductionBoard,
} from './ProductionLists';
import { useCutRequests } from './production-records';
import { UndoList } from './UndoList';

type Tab = 'cut' | 'sew' | 'sewing' | 'finishing';

const tabs: { value: Tab; label: string }[] = [
  { value: 'cut', label: 'Antrian potong' },
  { value: 'sew', label: 'Antrian jahit' },
  { value: 'sewing', label: 'Sedang dijahit' },
  { value: 'finishing', label: 'Finishing' },
];
const hancaPaths: Record<string, string> = {
  cut: '/hanca/cut',
  sew: '/hanca/handover',
  sewing: '/hanca/sewing',
};

export function ProductionPage() {
  const { role } = useOutletContext<Profile>();
  const [params, setParams] = useSearchParams();
  const allowedTabs = tabs.filter(({ value }) =>
    value === 'finishing' ? hasFinishingAccess(role) : hasSewingAccess(role),
  );
  const tab =
    allowedTabs.find((option) => option.value === params.get('tab'))?.value ??
    allowedTabs[0]?.value;
  const board = useProductionBoard();
  const requests = useCutRequests(hasSewingAccess(role));
  // PIC memakai menu sendiri dengan isi yang sama.
  if (role === 'pic_hanca')
    return (
      <Navigate
        replace
        to={hancaPaths[params.get('tab') ?? ''] ?? '/hanca/cut'}
      />
    );

  if (role === 'pic_finishing')
    return <Navigate replace to="/finishing/check" />;

  const rows = board.data ?? [];
  const counts: Record<Tab, number> = {
    cut:
      rows.reduce((total, row) => total + row.to_cut, 0) +
      (requests.data ?? []).reduce((total, row) => total + row.remaining, 0),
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
      <BoardStatus board={board} />
      {board.isSuccess && tab === 'cut' && <CutQueue rows={rows} />}
      {board.isSuccess && tab === 'sew' && <SewQueue rows={rows} />}
      {board.isSuccess && tab === 'sewing' && (
        <>
          <SewingList />
          <UndoList into="sewing" />
        </>
      )}
      {board.isSuccess && tab === 'finishing' && (
        <>
          <FinishingList />
          {hasSewingAccess(role) && <UndoList into="finishing" />}
          <UndoList into="rack" />
        </>
      )}
    </div>
  );
}
