import { ChevronRight, Hourglass } from 'lucide-react';
import { Link } from 'react-router';
import {
  groupLabels,
  orderNumber,
  platformLabels,
} from '@/features/orders/order-format';
import { stockDate } from '@/features/stock/stock-format';
import { cn } from '@/lib/utils';
import type { AutoCancel } from './dashboard-summary';

const days = [
  { key: 'today', label: 'Terancam batal hari ini' },
  { key: 'tomorrow', label: 'Terancam batal besok' },
] as const;

/** Hitungan mundur dibulatkan ke bawah agar tidak terkesan lebih longgar. */
function countdown(cancelBy: string, now: number) {
  const minutes = Math.floor((Date.parse(cancelBy) - now) / 60_000);
  if (minutes < 0) return 'Waktu habis, cek marketplace';
  const hours = Math.floor(minutes / 60);
  return hours > 0
    ? `Sisa ${hours} jam ${minutes % 60} menit`
    : `Sisa ${minutes} menit`;
}

/** Pesanan yang dibatalkan marketplace hari ini atau besok jika belum diserahkan ke kurir. */
export function AutoCancelPanel({
  data,
  now,
}: {
  data: AutoCancel;
  now: number;
}) {
  const rest = data.today + data.tomorrow - data.orders.length;
  return (
    <section aria-labelledby="auto-cancel-heading" className="space-y-3">
      <h2 id="auto-cancel-heading" className="text-base font-semibold">
        Segera kirim sebelum batal otomatis
      </h2>
      {data.orders.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Pesanan ini belum batal. Marketplace akan membatalkannya jika tidak
          dikirim.
        </p>
      )}
      <div className="overflow-hidden rounded-lg border bg-card">
        <ul className="grid grid-cols-2 gap-px bg-border">
          {days.map(({ key, label }) => {
            const total = data[key];
            const tone =
              key === 'today'
                ? 'bg-danger text-danger-foreground'
                : 'bg-warning text-warning-foreground';
            return (
              <li key={key} className="bg-card">
                <Link
                  to={`/orders?attention=cancel_${key}`}
                  className="flex h-full items-center gap-3 p-3 -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none sm:p-4"
                >
                  <span
                    className={cn(
                      'grid size-10 shrink-0 place-items-center rounded-md',
                      total > 0 ? tone : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Hourglass aria-hidden className="size-5" />
                  </span>
                  <span
                    className={cn(
                      'min-w-0',
                      total === 0 && 'text-muted-foreground',
                    )}
                  >
                    <span className="block text-2xl leading-7 font-semibold">
                      {orderNumber.format(total)}
                    </span>
                    <span className="block text-sm leading-tight">{label}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {data.orders.length > 0 && (
          <ul className="divide-y border-t">
            {data.orders.map((order) => (
              <li key={order.id}>
                <Link
                  to={`/orders?order=${order.id}`}
                  className="flex min-h-11 items-center gap-3 px-3 py-2.5 text-sm -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none sm:px-4"
                >
                  <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className="min-w-0 wrap-anywhere">
                      <span className="block font-medium">
                        {order.externalOrderId}
                      </span>
                      <span className="block text-muted-foreground">
                        {platformLabels[order.platform] ?? order.platform} ·{' '}
                        {order.storeName} ·{' '}
                        {groupLabels[order.group] ?? order.group}
                      </span>
                    </span>
                    <span className="sm:text-right">
                      <span
                        className={cn(
                          'inline-block rounded-md px-2 py-0.5 text-xs font-semibold',
                          order.today
                            ? 'bg-danger text-danger-foreground'
                            : 'bg-warning text-warning-foreground',
                        )}
                      >
                        {order.today
                          ? 'Terancam batal hari ini'
                          : 'Terancam batal besok'}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {order.cancelBy
                          ? `${countdown(order.cancelBy, now)} · ${stockDate.format(new Date(order.cancelBy))} WIB`
                          : 'Perkiraan, jam tidak tersedia'}
                      </span>
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-5 shrink-0 text-muted-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {rest > 0 && (
          <p className="border-t px-3 py-2.5 text-sm text-muted-foreground sm:px-4">
            {orderNumber.format(rest)} pesanan lain bisa dibuka lewat angka di
            atas.
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Waktu TikTok Shop berasal dari marketplace. Tanggal Shopee dihitung dari
        batas kirim, jadi bisa berbeda saat hari Minggu atau libur.
      </p>
    </section>
  );
}
