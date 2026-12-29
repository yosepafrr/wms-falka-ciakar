import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

const number = new Intl.NumberFormat('id-ID');

type Props = {
  page: number;
  pageSize: number;
  total: number | undefined;
  unit: 'produk' | 'pesanan';
  onPage: (page: number) => void;
  hasNext: boolean;
};

export function ListPagination({
  page,
  pageSize,
  total,
  unit,
  onPage,
  hasNext,
}: Props) {
  const pages = total === undefined ? undefined : Math.ceil(total / pageSize);
  useEffect(() => {
    if (pages !== undefined && page >= pages && page > 0)
      onPage(Math.max(0, pages - 1));
  }, [page, pages, onPage]);

  if (pages !== undefined && page > 0 && page >= pages) return null;

  return (
    <nav
      aria-label={'Halaman ' + unit}
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p
        aria-live="polite"
        className="text-sm text-muted-foreground tabular-nums"
      >
        Halaman {number.format(total === 0 ? 0 : page + 1)} dari{' '}
        {pages === undefined ? '-' : number.format(pages)}
        {' · '}Total {total === undefined ? '-' : number.format(total)} {unit}
      </p>
      {(page > 0 || hasNext) && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
          >
            Sebelumnya
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!hasNext}
            onClick={() => onPage(page + 1)}
          >
            Berikutnya
          </Button>
        </div>
      )}
    </nav>
  );
}
