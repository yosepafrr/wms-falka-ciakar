import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { groupLabels } from '@/features/orders/order-format';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { productionStageLabel } from '@/features/production/stages';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { SellerGoods, useSellerGoods } from './SellerGoods';

type View = 'waiting' | 'goods' | 'packed' | 'all';
const pageSize = 50;
const views: { value: View; label: string }[] = [
  { value: 'waiting', label: 'Menunggu packing' },
  { value: 'goods', label: 'Kirim ke gudang' },
  { value: 'packed', label: 'Sudah dipacking' },
  { value: 'all', label: 'Semua pesanan' },
];
const itemsSchema = z.array(
  z.object({
    product: z.string(),
    variant: z.string().nullable().optional(),
    sku: z.string().nullable().optional(),
    quantity: z.number().int(),
    imageUrl: z.string().nullable().optional(),
  }),
);

const priorityItemsSchema = z.array(
  z.object({ product: z.string(), quantity: z.number().int() }),
);

function SummaryTile({
  value,
  label,
}: {
  value: number | undefined;
  label: string;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <p className="text-2xl font-semibold tabular-nums">
        {value === undefined ? '–' : stockNumber.format(value)}
      </p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export function SellerOrdersPage() {
  const [params, setParams] = useSearchParams();
  const view =
    views.find(({ value }) => value === params.get('view'))?.value ?? 'waiting';
  const page = Math.max(0, Math.trunc(Number(params.get('page'))) || 0);
  function show(nextView: View, nextPage = 0) {
    setParams(
      {
        ...(nextView !== 'waiting' && { view: nextView }),
        ...(nextPage > 0 && { page: String(nextPage) }),
      },
      { replace: true },
    );
  }
  const summary = useQuery({
    queryKey: ['seller-summary'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_seller_summary')
        .abortSignal(signal)
        .single();
      if (error) throw new Error('Could not read the seller summary.');
      return data;
    },
    refetchInterval: 30_000,
  });
  const orders = useQuery({
    queryKey: ['seller-orders', view, page],
    enabled: view !== 'goods',
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_seller_orders', { p_view: view, p_offset: page * pageSize })
        .abortSignal(signal);
      if (error) throw new Error('Could not read seller orders.');
      return data.map((order) => ({
        ...order,
        items: itemsSchema.parse(order.items),
      }));
    },
    refetchInterval: 30_000,
  });
  const priorities = useQuery({
    queryKey: ['seller-orders', 'priorities'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_seller_priority_notes')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the priority notes.');
      return data.map((note) => ({
        ...note,
        items: priorityItemsSchema.parse(note.items),
      }));
    },
    refetchInterval: 30_000,
  });
  const goodsCount = useSellerGoods(0).data?.length ?? 0;
  const rows = orders.data?.slice(0, pageSize) ?? [];
  const hasNext = (orders.data?.length ?? 0) > pageSize;
  const noStore = summary.isSuccess && summary.data.store_count === 0;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Pesanan Toko Saya</h1>
        <p className="text-sm text-muted-foreground">
          Pantau pesanan yang sudah dibayar: mana yang masih menunggu packing di
          gudang dan mana yang sudah dipacking.
        </p>
      </div>
      {noStore ? (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          Belum ada toko yang terhubung ke akun Anda. Hubungi Super Admin untuk
          menautkan toko Shopee atau TikTok Shop milik Anda.
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryTile
              value={summary.data?.waiting_orders}
              label="Menunggu packing"
            />
            <SummaryTile
              value={summary.data?.packed_orders}
              label="Sudah dipacking, menunggu dikirim"
            />
            <SummaryTile value={summary.data?.store_count} label="Toko saya" />
          </div>
          <nav aria-label="Tampilan pesanan" className="flex flex-wrap gap-2">
            {views.map((option) => (
              <Button
                key={option.value}
                type="button"
                variant={view === option.value ? 'default' : 'outline'}
                aria-pressed={view === option.value}
                onClick={() => show(option.value)}
              >
                {option.label}
                {option.value === 'goods' &&
                  goodsCount > 0 &&
                  ` (${goodsCount > pageSize ? `${pageSize}+` : goodsCount})`}
              </Button>
            ))}
          </nav>
          {view === 'goods' && <SellerGoods />}
          {view !== 'goods' && orders.isPending && (
            <p role="status" className="text-sm text-muted-foreground">
              Memuat pesanan…
            </p>
          )}
          {orders.isError && (
            <div
              role="alert"
              className="space-y-3 rounded-xl border bg-card p-5"
            >
              <p className="text-sm text-danger-foreground">
                Pesanan gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void orders.refetch()}
              >
                Coba lagi
              </Button>
            </div>
          )}
          {orders.isSuccess && rows.length === 0 && (
            <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
              Tidak ada pesanan di sini.
            </p>
          )}
          {rows.length > 0 && (
            <ul className="space-y-3">
              {rows.map((order) => (
                <li
                  key={order.id}
                  className="space-y-3 rounded-2xl border bg-card p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5 wrap-anywhere">
                      <p className="font-semibold">
                        Pesanan {order.external_order_id}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {order.platform === 'shopee' ? 'Shopee' : 'TikTok Shop'}{' '}
                        · {order.store_name} ·{' '}
                        {stockDate.format(new Date(order.ordered_at))}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-3 py-1 text-sm',
                        order.packing_status === 'packed' &&
                          'bg-success text-success-foreground',
                        order.packing_status === 'waiting' &&
                          'bg-accent text-accent-foreground',
                        (order.packing_status === 'other' ||
                          order.packing_status === 'not_warehouse') &&
                          'bg-muted text-muted-foreground',
                      )}
                    >
                      {order.packing_status === 'packed'
                        ? 'Sudah dipacking'
                        : order.packing_status === 'waiting'
                          ? order.production_stage &&
                            order.production_stage !== 'ready'
                            ? `Produksi: ${productionStageLabel(order.production_stage)}`
                            : 'Menunggu packing'
                          : order.packing_status === 'not_warehouse'
                            ? 'Tidak diproses gudang'
                            : (groupLabels[order.status_group] ?? 'Lainnya')}
                    </span>
                  </div>
                  {order.packing_status === 'not_warehouse' && (
                    <p className="text-sm text-muted-foreground">
                      Pesanan ini tidak berisi produk yang diproses gudang Falka
                      Ciakar, jadi tidak masuk antrian packing gudang.
                    </p>
                  )}
                  {order.packing_status === 'packed' && order.packed_at && (
                    <p className="text-sm text-muted-foreground">
                      Dipacking {stockDate.format(new Date(order.packed_at))}
                    </p>
                  )}
                  {order.packing_status === 'waiting' &&
                    order.production_stage &&
                    order.production_stage !== 'ready' && (
                      <p className="text-sm text-muted-foreground">
                        Stok gudang belum cukup, pesanan masuk produksi. Tahap
                        saat ini:{' '}
                        <b className="text-foreground">
                          {productionStageLabel(order.production_stage)}
                        </b>
                        .
                      </p>
                    )}
                  {priorities.data
                    ?.filter((note) => note.order_id === order.id)
                    .map((note) => (
                      <div
                        key={note.id}
                        className="space-y-1 rounded-md border bg-accent p-3 text-sm text-accent-foreground wrap-anywhere"
                      >
                        <p className="font-semibold">
                          Gudang memakai{' '}
                          {note.items
                            .map(
                              (item) =>
                                `${item.product} ×${stockNumber.format(item.quantity)}`,
                            )
                            .join(', ')}{' '}
                          untuk pesanan lain yang bisa dikirim lebih dulu
                        </p>
                        <p>Alasan: {note.reason}</p>
                        <p className="text-xs">
                          {stockDate.format(new Date(note.created_at))}. Barang
                          pengganti masuk kebutuhan produksi gudang.
                        </p>
                      </div>
                    ))}
                  <ul className="divide-y rounded-xl border">
                    {order.items.map((item, index) => (
                      <li
                        key={`${item.sku ?? 'tanpa-sku'}-${index}`}
                        className="flex items-center gap-3 p-3"
                      >
                        <ProductPhoto
                          key={item.imageUrl ?? ''}
                          url={item.imageUrl ?? null}
                        />
                        <div className="min-w-0 flex-1 wrap-anywhere">
                          <p className="font-medium">{item.product}</p>
                          <p className="text-sm text-muted-foreground">
                            {[item.variant, item.sku && `SKU ${item.sku}`]
                              .filter(Boolean)
                              .join(' · ') || 'Tanpa SKU'}
                          </p>
                        </div>
                        <p className="text-lg font-semibold tabular-nums">
                          ×{stockNumber.format(item.quantity)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {(page > 0 || hasNext) && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={page === 0}
                onClick={() => show(view, page - 1)}
              >
                Sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!hasNext}
                onClick={() => show(view, page + 1)}
              >
                Berikutnya
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
