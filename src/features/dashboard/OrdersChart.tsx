import { useState } from 'react';
import { cn } from '@/lib/utils';
import type { DailyOrders } from './dashboard-summary';

const number = new Intl.NumberFormat('id-ID');
const shortDay = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  timeZone: 'UTC',
});
const shortDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'full',
  timeZone: 'UTC',
});
const series = [
  { key: 'tiktok', label: 'TikTok Shop', fill: 'bg-chart-tiktok' },
  { key: 'shopee', label: 'Shopee', fill: 'bg-chart-shopee' },
] as const;

/** Batang bertumpuk per hari. Angka tiap platform tersedia saat disorot, difokus, dan di tabel. */
export function OrdersChart({ days }: { days: DailyOrders[] }) {
  const [active, setActive] = useState<string>();
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...days.map((day) => day.shopee + day.tiktok));
  const shown = days.find((day) => day.date === active);

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 text-sm text-muted-foreground">
        <ul className="flex flex-wrap gap-x-4">
          {[...series].reverse().map((item) => (
            <li key={item.key} className="flex items-center gap-2">
              <span
                aria-hidden
                className={cn('size-2.5 rounded-xs', item.fill)}
              />
              {item.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          aria-pressed={showTable}
          onClick={() => setShowTable((value) => !value)}
          className="min-h-11 rounded-md px-2 font-medium text-primary hover:underline"
        >
          {showTable ? 'Lihat grafik' : 'Lihat tabel'}
        </button>
      </div>
      {showTable ? (
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              <th className="py-1.5 font-medium">Tanggal</th>
              <th className="py-1.5 text-right font-medium">Shopee</th>
              <th className="py-1.5 text-right font-medium">TikTok Shop</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {days.map((day) => (
              <tr key={day.date} className="border-b last:border-b-0">
                <th className="py-1.5 text-left font-normal">
                  {shortDay.format(new Date(day.date))},{' '}
                  {shortDate.format(new Date(day.date))}
                </th>
                <td className="text-right">{number.format(day.shopee)}</td>
                <td className="text-right">{number.format(day.tiktok)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <ol className="-mx-2 grid flex-1 grid-cols-7 sm:mx-0">
            {days.map((day) => {
              const total = day.shopee + day.tiktok;
              return (
                <li key={day.date}>
                  <button
                    type="button"
                    aria-label={`${fullDate.format(new Date(day.date))}: Shopee ${number.format(day.shopee)}, TikTok Shop ${number.format(day.tiktok)}`}
                    onPointerEnter={() => setActive(day.date)}
                    onPointerLeave={() => setActive(undefined)}
                    onFocus={() => setActive(day.date)}
                    onBlur={() => setActive(undefined)}
                    onClick={() => setActive(day.date)}
                    className={cn(
                      'flex w-full flex-col items-center rounded-md pt-1 pb-1.5 transition-colors duration-150 motion-reduce:transition-none',
                      active === day.date && 'bg-muted',
                    )}
                  >
                    <span className="flex h-36 w-full flex-col items-center justify-end border-b">
                      <span className="mb-1 text-sm font-medium tabular-nums">
                        {number.format(total)}
                      </span>
                      {total > 0 && (
                        <span
                          className="flex w-6 flex-col gap-0.5 overflow-hidden rounded-t"
                          style={{ height: `${(total / max) * 80}%` }}
                        >
                          {series.map(
                            (item) =>
                              day[item.key] > 0 && (
                                <span
                                  key={item.key}
                                  className={cn('min-h-0.5 basis-0', item.fill)}
                                  style={{ flexGrow: day[item.key] }}
                                />
                              ),
                          )}
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 text-xs leading-tight">
                      {shortDay.format(new Date(day.date))}
                      <span className="block text-muted-foreground">
                        {shortDate.format(new Date(day.date))}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p aria-hidden className="min-h-5 text-sm text-muted-foreground">
            {shown
              ? `${fullDate.format(new Date(shown.date))}: Shopee ${number.format(shown.shopee)}, TikTok Shop ${number.format(shown.tiktok)}`
              : 'Arahkan atau ketuk batang untuk rincian per platform.'}
          </p>
        </>
      )}
    </div>
  );
}
