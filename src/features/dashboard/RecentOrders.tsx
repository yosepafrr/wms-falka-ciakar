import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ImageIcon, PackageOpen } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';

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
  cursor: OrderCursor | null,
  forProcessing: boolean,
  signal: AbortSignal,
) {
  if (forProcessing) {
    const { data, error } = await getSupabaseClient()
      .rpc(
        'get_warehouse_orders',
        cursor
          ? {
              p_before_ordered_at: cursor.ordered_at,
              p_before_id: cursor.id,
            }
          : {},
      )
      .abortSignal(signal);
    if (error) throw new Error('Could not read warehouse orders.');
    return data.map((order) => ({
      ...order,
      items: itemsSchema.parse(order.items),
      marketplace_stores: { display_name: order.store_name },
    }));
  }
  let request = getSupabaseClient()
    .from('orders')
    .select(
      'id, external_order_id, ordered_at, source_status, items, marketplace_stores(platform, display_name)',
    )
    .order('ordered_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1)
    .abortSignal(signal);
  if (cursor) {
    const { ordered_at, id } = cursor;
    request = request.or(
      `ordered_at.lt.${ordered_at},and(ordered_at.eq.${ordered_at},id.lt.${id})`,
    );
  }
  const { data, error } = await request;
  if (error) throw new Error('Could not read marketplace orders.');
  return data.map((order) => ({
    ...order,
    items: itemsSchema.parse(order.items),
  }));
}

export function RecentOrders() {
  const [forProcessing, setForProcessing] = useState(false);
  const [cursors, setCursors] = useState<(OrderCursor | null)[]>([null]);
  const cursor = cursors.at(-1) ?? null;
  const ordersQuery = useQuery({
    queryKey: ['marketplace-orders', forProcessing, cursor],
    queryFn: ({ signal }) => getOrders(cursor, forProcessing, signal),
    refetchInterval: 15_000,
  });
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
            {forProcessing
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
                    <span>{order.marketplace_stores.display_name}</span>
                    <time dateTime={order.ordered_at}>
                      {orderDate.format(new Date(order.ordered_at))}
                    </time>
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
