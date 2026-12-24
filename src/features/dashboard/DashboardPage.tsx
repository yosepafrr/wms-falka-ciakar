import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CalendarClock,
  CircleCheck,
  MessageSquareText,
  Printer,
  TriangleAlert,
} from 'lucide-react';
import { Link, Navigate, useOutletContext } from 'react-router';
import { OperationalDate } from '@/app/OperationalDate';
import { Button } from '@/components/ui/button';
import type { Profile } from '@/features/auth/RequireProfile';
import { hasWarehouseAccess, homePath } from '@/features/auth/roles';
import {
  attentionLabels,
  orderDate,
  orderNumber,
  platformLabels,
  type Attention,
} from '@/features/orders/order-format';
import { StageTrack } from '@/features/orders/StageTrack';
import { cn } from '@/lib/utils';
import { AutoCancelPanel } from './AutoCancelPanel';
import { getDashboardSummary } from './dashboard-summary';
import { OrdersChart } from './OrdersChart';

const attentionItems: {
  // Batal otomatis punya bagian sendiri di atas.
  kind: Exclude<Attention, 'cancel_today' | 'cancel_tomorrow'>;
  Icon: typeof Printer;
  tone: string;
}[] = [
  {
    kind: 'cancel_request',
    Icon: Ban,
    tone: 'bg-danger text-danger-foreground',
  },
  {
    kind: 'overdue',
    Icon: TriangleAlert,
    tone: 'bg-danger text-danger-foreground',
  },
  {
    kind: 'today',
    Icon: CalendarClock,
    tone: 'bg-warning text-warning-foreground',
  },
  {
    kind: 'unprinted',
    Icon: Printer,
    tone: 'bg-warning text-warning-foreground',
  },
  {
    kind: 'message',
    Icon: MessageSquareText,
    tone: 'bg-warning text-warning-foreground',
  },
];

const productionItems = [
  { key: 'cut', label: 'Antrian potong' },
  { key: 'sew', label: 'Antrian jahit' },
  { key: 'sewing', label: 'Sedang dijahit' },
  { key: 'finishing', label: 'Finishing' },
] as const;

function Panel({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-4 sm:p-5"
    >
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function DashboardPage() {
  const { role } = useOutletContext<Profile>();
  const allowed = hasWarehouseAccess(role);
  const summary = useQuery({
    enabled: allowed,
    queryKey: ['dashboard-summary'],
    queryFn: ({ signal }) => getDashboardSummary(signal),
    refetchInterval: 30_000,
  });

  if (!allowed) return <Navigate replace to={homePath(role)} />;

  const data = summary.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Dasbor gudang</h1>
        <OperationalDate />
      </div>

      {summary.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat ringkasan…
        </p>
      )}
      {summary.isError && (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-danger-foreground">
            {data
              ? 'Ringkasan gagal diperbarui. Angka di bawah mungkin sudah berubah.'
              : 'Ringkasan gagal dimuat. Periksa koneksi lalu coba lagi.'}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void summary.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}

      {data && (
        <>
          {data.autoCancel && (
            <AutoCancelPanel
              data={data.autoCancel}
              now={summary.dataUpdatedAt}
            />
          )}
          <section aria-labelledby="attention-heading" className="space-y-3">
            <h2 id="attention-heading" className="text-base font-semibold">
              Perlu perhatian
            </h2>
            {Object.values(data.attention).every((total) => total === 0) ? (
              <p className="flex items-center gap-3 rounded-lg border bg-card p-4 text-sm">
                <CircleCheck
                  aria-hidden
                  className="size-5 text-success-foreground"
                />
                Tidak ada yang mendesak.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
                {attentionItems.map(({ kind, Icon, tone }) => {
                  const total = data.attention[kind];
                  const cancelRequest = kind === 'cancel_request';
                  if (cancelRequest && total === 0) return null;
                  return (
                    <li
                      key={kind}
                      className={cn(
                        'bg-card',
                        cancelRequest && 'col-span-full',
                      )}
                    >
                      <Link
                        to={`/orders?attention=${kind}`}
                        className="flex h-full items-center gap-3 p-3 -outline-offset-2 transition-colors duration-150 hover:bg-muted motion-reduce:transition-none sm:p-4"
                      >
                        <span
                          className={cn(
                            'grid size-10 shrink-0 place-items-center rounded-md',
                            total > 0 ? tone : 'bg-muted text-muted-foreground',
                          )}
                        >
                          <Icon aria-hidden className="size-5" />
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
                          <span className="block text-sm leading-tight">
                            {attentionLabels[kind]}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="stages-heading" className="space-y-3">
            <h2 id="stages-heading" className="text-base font-semibold">
              Pesanan perlu dikirim
            </h2>
            <StageTrack
              countOf={(groups) =>
                Object.entries(data.stages).reduce(
                  (sum, [group, total]) =>
                    groups.includes(group) ? sum + total : sum,
                  0,
                )
              }
            />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel id="production-heading" title="Produksi dan stok">
              <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-4">
                {productionItems.map(({ key, label }) => (
                  <li key={key}>
                    <Link
                      to={`/wms/production?tab=${key}`}
                      className="group block min-h-11 rounded-md py-1.5"
                    >
                      <span className="block text-lg leading-6 font-semibold">
                        {orderNumber.format(data.production[key])}{' '}
                        <span className="text-sm font-normal text-muted-foreground">
                          pcs
                        </span>
                      </span>
                      <span className="block text-sm text-muted-foreground group-hover:underline">
                        {label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <h3 className="mt-2 border-t pt-3 text-sm font-semibold">
                Stok rak kurang untuk pesanan
              </h3>
              {data.shortages.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Tidak ada SKU gudang yang kurang. Pesanan tanpa SKU gudang
                  tidak dihitung.
                </p>
              ) : (
                <ul className="divide-y">
                  {data.shortages.map((item) => (
                    <li key={item.sku}>
                      <Link
                        to={`/wms/stock?q=${encodeURIComponent(item.sku)}`}
                        className="group flex min-h-11 items-center justify-between gap-3 py-1.5 text-sm"
                      >
                        <span className="min-w-0 wrap-anywhere">
                          <span className="block font-medium group-hover:underline">
                            {item.product}
                          </span>
                          <span className="block text-muted-foreground">
                            SKU {item.sku}
                          </span>
                        </span>
                        <span className="shrink-0 font-medium">
                          Kurang {orderNumber.format(item.quantity)} pcs
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {data.shortageTotal > data.shortages.length && (
                <p className="text-sm text-muted-foreground">
                  {orderNumber.format(
                    data.shortageTotal - data.shortages.length,
                  )}{' '}
                  SKU lain juga kurang.
                </p>
              )}
            </Panel>
            <Panel id="daily-heading" title="Pesanan masuk 7 hari terakhir">
              <OrdersChart days={data.daily} />
              <p className="text-xs text-muted-foreground">
                Pesanan yang dibatalkan tidak dihitung.
              </p>
            </Panel>
          </div>

          {data.stores && (
            <section aria-labelledby="stores-heading" className="space-y-3">
              <h2 id="stores-heading" className="text-base font-semibold">
                Koneksi toko
              </h2>
              {data.stores.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada toko terhubung.{' '}
                  <Link
                    to="/marketplace-stores"
                    className="inline-flex min-h-11 items-center font-medium text-primary underline"
                  >
                    Hubungkan toko
                  </Link>
                </p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {data.stores.map((store) => (
                    <li key={store.platform}>
                      <Link
                        to="/marketplace-stores"
                        className="block rounded-lg border bg-card px-4 py-3 text-sm transition-colors duration-150 hover:bg-muted motion-reduce:transition-none"
                      >
                        <span className="font-medium">
                          {platformLabels[store.platform] ?? store.platform}:{' '}
                          {orderNumber.format(store.total)} toko
                        </span>
                        <span className="block text-muted-foreground">
                          {store.lastSyncedAt
                            ? `Pesanan terakhir diperbarui ${orderDate.format(new Date(store.lastSyncedAt))}`
                            : 'Belum ada pesanan masuk'}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
