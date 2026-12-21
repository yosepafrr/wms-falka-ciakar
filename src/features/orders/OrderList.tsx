import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ImageIcon, PackageOpen } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

const pageSize = 20;
const number = new Intl.NumberFormat('id-ID');
const orderDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
const itemsSchema = z.array(
  z.object({
    product: z.string(),
    variant: z.string().nullable(),
    sku: z.string().nullable(),
    quantity: z.number().int().positive(),
    imageUrl: z
      .url({ protocol: /^https$/, hostname: z.regexes.domain })
      .nullish()
      .catch(null),
  }),
);
const cursorSchema = z.object({
  id: z.uuid(),
  ordered_at: z.iso.datetime({ offset: true }),
});
type OrderCursor = z.infer<typeof cursorSchema>;

/** Kelompok status dari status asli Shopee dan TikTok Shop (ADR-014). */
const orderGroups = [
  { value: 'all', label: 'Semua' },
  { value: 'unpaid', label: 'Belum dibayar' },
  { value: 'ready', label: 'Siap dikirim' },
  { value: 'packed', label: 'Sudah dipacking' },
  { value: 'shipped', label: 'Dikirim' },
  { value: 'completed', label: 'Selesai' },
  { value: 'cancelled', label: 'Dibatalkan' },
  { value: 'failed', label: 'Gagal kirim' },
  { value: 'returned', label: 'Pengembalian' },
  { value: 'other', label: 'Lainnya' },
] as const;
type OrderGroup = (typeof orderGroups)[number]['value'];
const groupLabels: Record<string, string> = Object.fromEntries(
  orderGroups.map((group) => [group.value, group.label]),
);
const groupTone: Record<string, string> = {
  unpaid: 'bg-muted text-muted-foreground',
  ready: 'bg-accent text-accent-foreground',
  packed: 'bg-success text-success-foreground',
  shipped: 'bg-accent text-accent-foreground',
  completed: 'bg-success text-success-foreground',
  cancelled: 'bg-danger text-danger-foreground',
  failed: 'bg-danger text-danger-foreground',
  returned: 'bg-danger text-danger-foreground',
  other: 'bg-muted text-muted-foreground',
};

function OrderItemThumbnail({ imageUrl }: { imageUrl?: string | null }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
      {imageUrl && !failed ? (
        <img
          alt=""
          src={imageUrl}
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <ImageIcon aria-hidden className="size-5" />
      )}
    </div>
  );
}

async function getOrders(
  group: OrderGroup,
  cursor: OrderCursor | null,
  forProcessing: boolean,
  signal: AbortSignal,
) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_order_list', {
      p_group: group,
      p_warehouse_only: forProcessing,
      ...(cursor
        ? { p_before_ordered_at: cursor.ordered_at, p_before_id: cursor.id }
        : {}),
    })
    .abortSignal(signal);
  if (error) throw new Error('Could not read marketplace orders.');
  return data.map((order) => ({
    ...order,
    items: itemsSchema.parse(order.items),
  }));
}

async function getGroupCounts(forProcessing: boolean, signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_order_group_counts', { p_warehouse_only: forProcessing })
    .abortSignal(signal);
  if (error) throw new Error('Could not read order counts.');
  return new Map(data.map((row) => [row.status_group, row.total]));
}

export function OrderList() {
  const [group, setGroup] = useState<OrderGroup>('all');
  const [forProcessing, setForProcessing] = useState(false);
  const [cursors, setCursors] = useState<(OrderCursor | null)[]>([null]);
  const cursor = cursors.at(-1) ?? null;
  const ordersQuery = useQuery({
    queryKey: ['marketplace-orders', group, forProcessing, cursor],
    queryFn: ({ signal }) => getOrders(group, cursor, forProcessing, signal),
    refetchInterval: 15_000,
  });
  const countsQuery = useQuery({
    queryKey: ['marketplace-order-counts', forProcessing],
    queryFn: ({ signal }) => getGroupCounts(forProcessing, signal),
    refetchInterval: 15_000,
  });
  const counts = countsQuery.data;
  const total = counts
    ? [...counts.values()].reduce((sum, value) => sum + value, 0)
    : undefined;
  const current = ordersQuery.data?.slice(0, pageSize) ?? [];
  const hasNext = (ordersQuery.data?.length ?? 0) > pageSize;

  function nextPage() {
    const last = current.at(-1);
    if (last) setCursors((pages) => [...pages, cursorSchema.parse(last)]);
  }

  return (
    <section
      aria-labelledby="orders-heading"
      className="overflow-hidden rounded-2xl border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
        <h2 id="orders-heading" className="text-base font-semibold">
          Pesanan masuk
        </h2>
        <div
          role="group"
          aria-label="Tampilan pesanan"
          className="flex flex-wrap gap-2"
        >
          {[false, true].map((value) => (
            <Button
              key={String(value)}
              type="button"
              variant={forProcessing === value ? 'default' : 'outline'}
              aria-pressed={forProcessing === value}
              onClick={() => {
                setForProcessing(value);
                setCursors([null]);
              }}
            >
              {value ? 'SKU diproses' : 'Semua pesanan'}
            </Button>
          ))}
        </div>
      </div>
      <nav
        aria-label="Kelompok status pesanan"
        className="flex flex-wrap gap-2 border-b px-5 py-3 sm:px-6"
      >
        {orderGroups.map((option) => {
          const count =
            option.value === 'all' ? total : (counts?.get(option.value) ?? 0);
          return (
            <Button
              key={option.value}
              type="button"
              variant={group === option.value ? 'default' : 'outline'}
              aria-pressed={group === option.value}
              onClick={() => {
                setGroup(option.value);
                setCursors([null]);
              }}
            >
              {option.label}
              {count !== undefined && (
                <span className="rounded-full bg-background/20 px-1.5 text-xs tabular-nums">
                  {number.format(count)}
                </span>
              )}
            </Button>
          );
        })}
      </nav>
      {ordersQuery.isPending && (
        <p role="status" className="p-5 text-sm text-muted-foreground">
          Memuat pesanan…
        </p>
      )}
      {ordersQuery.isError && (
        <div className="space-y-3 p-5">
          <p role="alert" className="text-sm text-danger-foreground">
            Pesanan gagal dimuat. Periksa koneksi lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void ordersQuery.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {ordersQuery.isSuccess && current.length === 0 && (
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 px-5 py-8 text-center">
          <div className="grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
            <PackageOpen aria-hidden className="size-6" />
          </div>
          <p className="text-sm text-muted-foreground">
            {group !== 'all'
              ? `Tidak ada pesanan di kelompok ${groupLabels[group]}.`
              : forProcessing
                ? 'Belum ada pesanan dengan SKU yang aktif untuk diproses.'
                : 'Belum ada data pesanan.'}
          </p>
        </div>
      )}
      {current.length > 0 && (
        <ul className="divide-y">
          {current.map((order) => (
            <li key={order.id} className="px-5 sm:px-6">
              <details>
                <summary className="cursor-pointer rounded-sm py-4 focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="font-semibold break-all">
                    {order.external_order_id}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span>{order.store_name}</span>
                    <time dateTime={order.ordered_at}>
                      {orderDate.format(new Date(order.ordered_at))}
                    </time>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-xs font-medium',
                        groupTone[order.status_group] ??
                          'bg-muted text-muted-foreground',
                      )}
                    >
                      {groupLabels[order.status_group] ?? 'Lainnya'}
                    </span>
                    <span>
                      Status marketplace{' '}
                      <strong className="font-medium text-foreground">
                        {order.source_status}
                      </strong>
                    </span>
                  </span>
                </summary>
                {order.items.length === 0 ? (
                  <p className="pb-4 text-sm text-muted-foreground">
                    Rincian produk belum tersedia.
                  </p>
                ) : (
                  <ul className="mb-4 divide-y rounded-lg border bg-background">
                    {order.items.map((item, index) => (
                      <li
                        key={index}
                        className="flex items-start gap-3 px-3 py-3 text-sm sm:px-4"
                      >
                        <OrderItemThumbnail
                          key={item.imageUrl}
                          imageUrl={item.imageUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium wrap-anywhere">
                            {item.product}
                          </p>
                          {item.variant && (
                            <p className="mt-1 text-muted-foreground wrap-anywhere">
                              {item.variant}
                            </p>
                          )}
                          {item.sku ? (
                            <p className="mt-1 text-muted-foreground wrap-anywhere">
                              SKU{' '}
                              <strong className="font-semibold text-foreground">
                                {item.sku}
                              </strong>
                            </p>
                          ) : (
                            <p className="mt-1 text-muted-foreground">
                              SKU belum tersedia
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-right font-medium tabular-nums">
                          {number.format(item.quantity)} unit
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </li>
          ))}
        </ul>
      )}
      {(hasNext || cursor) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 sm:px-6">
          <p className="text-sm text-muted-foreground">
            Halaman {number.format(cursors.length)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!cursor}
              onClick={() => setCursors((pages) => pages.slice(0, -1))}
            >
              Sebelumnya
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!hasNext || ordersQuery.isPending}
              onClick={nextPage}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
