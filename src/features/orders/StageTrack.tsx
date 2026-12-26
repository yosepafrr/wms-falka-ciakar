import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { orderNumber, stages, type Processed } from './order-format';

/**
 * Jalur kerja pengiriman. Di Daftar Pesanan tahap menjadi saringan, sedangkan di dasbor
 * tahap menjadi tautan ke daftar yang sudah tersaring.
 */
export function StageTrack({
  value,
  countOf,
  onChange,
}: {
  value?: Processed;
  countOf: (groups: readonly string[]) => number | undefined;
  onChange?: (value: Processed) => void;
}) {
  const tone = (active: boolean) =>
    cn(
      'flex min-h-16 flex-col justify-center px-3 py-2 text-left transition-colors duration-150 outline-none focus-visible:underline focus-visible:decoration-2 focus-visible:underline-offset-4 motion-reduce:transition-none sm:px-6',
      active
        ? 'bg-primary text-primary-foreground'
        : 'bg-secondary text-secondary-foreground hover:bg-accent',
    );
  const count = (groups: readonly string[]) => {
    const total = countOf(groups);
    return total === undefined ? '–' : orderNumber.format(total);
  };
  const step = (target: Processed, className: string, children: ReactNode) =>
    onChange ? (
      <button
        key={target}
        type="button"
        aria-pressed={value === target}
        onClick={() => onChange(target)}
        className={cn(tone(value === target), className)}
      >
        {children}
      </button>
    ) : (
      <Link
        key={target}
        to={target === 'all' ? '/orders' : `/orders?stage=${target}`}
        className={cn(tone(false), className)}
      >
        {children}
      </Link>
    );

  return (
    <div
      role="group"
      aria-label="Tahap pengerjaan"
      className="flex flex-col gap-2 sm:flex-row"
    >
      {step(
        'all',
        'rounded-md sm:w-32',
        <>
          <span className="text-xl leading-6 font-semibold tabular-nums">
            {count(stages.map(({ group }) => group))}
          </span>
          <span className="text-sm">Semua tahap</span>
        </>,
      )}
      <div className="grid flex-1 grid-cols-3">
        {stages.map((stage) =>
          step(
            stage.value,
            cn(
              'stage not-first:-ml-1.5 not-first:pl-6 sm:not-first:pl-8',
              stage.value === 'pending' &&
                (countOf([stage.group]) ?? 0) > 0 &&
                'border-b-4 border-tape',
            ),
            <>
              <span className="text-xl leading-6 font-semibold tabular-nums">
                {count([stage.group])}
              </span>
              <span className="text-sm leading-tight">{stage.label}</span>
            </>,
          ),
        )}
      </div>
    </div>
  );
}
