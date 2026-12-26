import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PackageCheck, Printer, Undo2 } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { CancelRequestBadge, DueBadge } from '@/features/orders/OrderParts';
import {
  ManualDeliveryInfo,
  manualDeliverySchema,
} from '@/features/orders/ManualDelivery';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { productionStageLabel } from '@/features/production/stages';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  packingError,
  platformName,
  queueItemsSchema,
  sellerItemsSchema,
  useInvalidatePacking,
} from './packing-format';
import { PrioritizeOrder } from './PrioritizeOrder';
import { PriorityNotes } from './PriorityNotes';
import { priorityNotesSchema } from './priority';
import { ScanPacking } from './ScanPacking';
import {
  PackingShipping,
  shippingReady,
  shippingSchema,
} from './PackingShipping';
import { SellerItems } from './SellerItems';

type Tab = 'queue' | 'packed';
type QueueView = 'all' | 'ready' | 'not_ready';
const pageSize = 50;
const combinedOrdersSchema = z
  .array(
    z.object({
      id: z.string(),
      externalOrderId: z.string(),
      packed: z.boolean(),
    }),
  )
  // Database yang belum memakai migrasi terbaru tidak mengirim kolom ini.
  .default([]);
const packedItemsSchema = z.array(
  z.object({
    sku: z.string(),
    product: z.string(),
    quantity: z.number().int(),
  }),
);

function LoadState({
  query,
  empty,
  emptyText = 'Tidak ada pesanan di sini.',
}: {
  query: { isPending: boolean; isError: boolean; refetch: () => unknown };
  empty: boolean;
  emptyText?: string;
}) {
  if (query.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Memuat pesanan…
      </p>
    );
  if (query.isError)
    return (
      <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
        <p className="text-sm text-danger-foreground">
          Pesanan gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void query.refetch()}
        >
          Coba lagi
        </Button>
      </div>
    );
  if (empty)
    return (
      <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        {emptyText}
      </p>
    );
  return null;
}

function Pager({
  page,
  hasNext,
  onChange,
}: {
  page: number;
  hasNext: boolean;
  onChange: (page: number) => void;
}) {
  if (page === 0 && !hasNext) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
      >
        Sebelumnya
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={!hasNext}
        onClick={() => onChange(page + 1)}
      >
        Berikutnya
      </Button>
    </div>
  );
}

const emptyQueueText: Record<QueueView, string> = {
  all: 'Tidak ada pesanan yang menunggu packing.',
  ready:
    'Belum ada pesanan yang barangnya lengkap. Lihat Belum siap untuk mengetahui barang yang kurang.',
  not_ready: 'Semua pesanan di antrian sudah siap dipacking.',
};

function PackingQueue() {
  const [view, setView] = useState<QueueView>('all');
  const [page, setPage] = useState(0);
  const counts = useQuery({
    queryKey: ['packing-counts'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_packing_counts')
        .abortSignal(signal)
        .single();
      if (error) throw new Error('Could not read the packing counts.');
      return data;
    },
    refetchInterval: 15_000,
  });
  const total = counts.data && {
    all: counts.data.ready + counts.data.not_ready,
    ready: counts.data.ready,
    not_ready: counts.data.not_ready,
  };
  const invalidate = useInvalidatePacking();
  const queue = useQuery({
    queryKey: ['packing-queue', view, page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_packing_queue', {
          p_offset: page * pageSize,
          p_view: view,
        })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the packing queue.');
      return data.map((order) => ({
        ...order,
        items: queueItemsSchema.parse(order.items),
        sellerItems: sellerItemsSchema.parse(order.seller_items),
        // Prioritas yang dibatalkan hanya tampil di riwayat detail pesanan.
        priorities: priorityNotesSchema
          .parse(order.priorities)
          .filter((note) => !note.cancelledAt),
        delivery: manualDeliverySchema.parse(order.delivery),
        shipping: shippingSchema.parse(order.shipping),
        combinedOrders: combinedOrdersSchema.parse(order.combined_orders),
      }));
    },
    refetchInterval: 15_000,
  });
  const orderIds = queue.data?.map((order) => order.id) ?? [];
  const marks = useQuery({
    queryKey: ['packing-queue', 'picking-marks', orderIds],
    enabled: orderIds.length > 0,
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_picking_marks', { p_order_ids: orderIds })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the picking marks.');
      return new Map(data.map((mark) => [mark.order_id, mark]));
    },
    refetchInterval: 15_000,
  });
  const pack = useMutation({
    async mutationFn(orderId: string) {
      const { error } = await getSupabaseClient().rpc('pack_order', {
        p_order_id: orderId,
      });
      if (error) throw new Error(packingError(error.message));
    },
    async onSuccess(_, orderId) {
      const order = queue.data?.find((item) => item.id === orderId);
      await invalidate();
      toast.success(
        `Pesanan ${order?.external_order_id ?? ''} ditandai sudah dipacking.`,
      );
    },
    onError(error) {
      void invalidate();
      toast.error(error.message);
    },
  });
  const rows = queue.data?.slice(0, pageSize) ?? [];

  return (
    <>
      <div className="space-y-2">
        <div
          role="group"
          aria-label="Saring kesiapan pesanan"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              ['all', 'Semua'],
              ['ready', 'Siap dipacking'],
              ['not_ready', 'Belum siap'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              variant="outline"
              className={cn(
                view === value &&
                  'border-primary bg-accent text-accent-foreground ring-1 ring-primary',
              )}
              aria-pressed={view === value}
              onClick={() => {
                setView(value);
                setPage(0);
              }}
            >
              {label}
              {total && ` (${stockNumber.format(total[value])})`}
            </Button>
          ))}
          <Button asChild variant="outline">
            <Link to="/wms/picking-list">
              <Printer aria-hidden />
              Cetak daftar ambil
            </Link>
          </Button>
        </div>
        {view === 'not_ready' && (
          <p className="text-sm text-muted-foreground">
            Stok disimpan untuk pesanan yang lebih lama. Barang bisa tertulis
            kurang walau masih ada di rak karena sudah menjadi bagian pesanan
            lain.
          </p>
        )}
      </div>
      <LoadState
        query={queue}
        empty={queue.isSuccess && rows.length === 0}
        emptyText={emptyQueueText[view]}
      />
      {rows.length > 0 && (
        <ul className="space-y-3">
          {rows.map((order) => {
            const stocked = order.short_quantity === 0;
            const received = order.sellerItems.every((item) => item.receivedAt);
            const undecided = order.delivery?.method === null;
            const complete = stocked && received && !undecided;
            const busy = pack.isPending && pack.variables === order.id;
            const mark = marks.data?.get(order.id);
            return (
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
                      {platformName(order.platform)} · {order.store_name} ·{' '}
                      {stockDate.format(new Date(order.ordered_at))}
                    </p>
                    <div className="py-1 empty:hidden">
                      <CancelRequestBadge requested={order.cancel_requested} />
                    </div>
                    <DueBadge
                      status={order.due_status}
                      shipBy={order.ship_by}
                    />
                    {mark && (
                      <Link
                        to={`/wms/picking-list?sheet=${mark.sheet_id}`}
                        className="inline-flex min-h-11 items-center gap-1.5 text-sm underline underline-offset-4"
                      >
                        <Printer aria-hidden className="size-4 shrink-0" />
                        {mark.changed
                          ? `Isi berubah setelah dicetak di daftar ambil no. ${mark.sheet_id}`
                          : `Daftar ambil no. ${mark.sheet_id} dicetak ${stockDate.format(new Date(mark.printed_at))} WIB`}
                      </Link>
                    )}
                  </div>
                  <span
                    className={cn(
                      'rounded-md px-3 py-1 text-sm',
                      order.ready
                        ? 'bg-success text-success-foreground'
                        : stocked
                          ? 'bg-warning text-warning-foreground'
                          : 'bg-danger text-danger-foreground',
                    )}
                  >
                    {order.ready
                      ? 'Siap dipacking'
                      : complete
                        ? !shippingReady(order)
                          ? !order.shipping
                            ? 'Status pengiriman belum tersedia'
                            : order.shipping.arranged
                              ? 'Menunggu cetak resi'
                              : 'Menunggu atur pengiriman'
                          : 'Menunggu pesanan satu paket'
                        : stocked
                          ? undecided && received
                            ? 'Menunggu pilihan penyerahan'
                            : 'Menunggu barang seller'
                          : `Kurang ${stockNumber.format(order.short_quantity)} pcs`}
                  </span>
                </div>
                {order.combinedOrders.length > 0 && (
                  <div className="rounded-md bg-warning px-3 pt-2 text-sm text-warning-foreground wrap-anywhere">
                    <p className="font-semibold">
                      Satukan dalam satu paket dengan pesanan:
                    </p>
                    <ul className="flex flex-wrap gap-x-4">
                      {order.combinedOrders.map((other) => (
                        <li key={other.id} className="flex items-center gap-1">
                          <Link
                            to={`/orders?order=${other.id}`}
                            className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                          >
                            {other.externalOrderId}
                          </Link>
                          {other.packed && <span>(sudah dipacking)</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <ul className="divide-y rounded-xl border">
                  {order.items.map((item) => (
                    <li key={item.sku} className="flex items-center gap-3 p-3">
                      <ProductPhoto key={item.imageUrl} url={item.imageUrl} />
                      <div className="min-w-0 flex-1 wrap-anywhere">
                        <p className="font-medium">{item.product}</p>
                        <p className="text-sm text-muted-foreground">
                          SKU {item.sku}
                          {item.variant ? ` · ${item.variant}` : ''}
                        </p>
                        {item.short > 0 && (
                          <p className="text-sm text-danger-foreground">
                            Kurang {stockNumber.format(item.short)} pcs di rak ·{' '}
                            {productionStageLabel(item.stage)}
                          </p>
                        )}
                      </div>
                      <p className="text-lg font-semibold tabular-nums">
                        ×{stockNumber.format(item.quantity)}
                      </p>
                    </li>
                  ))}
                </ul>
                {order.delivery && (stocked || order.delivery.method) && (
                  <ManualDeliveryInfo delivery={order.delivery} />
                )}
                <SellerItems items={order.sellerItems} orderId={order.id} />
                <PriorityNotes notes={order.priorities} orderId={order.id} />
                <div className="flex flex-wrap items-center gap-2">
                  {!stocked && received && (
                    <PrioritizeOrder
                      orderId={order.id}
                      externalOrderId={order.external_order_id}
                    />
                  )}
                  <Button
                    type="button"
                    className="w-full sm:w-auto"
                    disabled={
                      !complete || !shippingReady(order) || pack.isPending
                    }
                    onClick={() => pack.mutate(order.id)}
                  >
                    <PackageCheck aria-hidden />
                    {busy ? 'Menyimpan…' : 'Tandai sudah dipacking'}
                  </Button>
                  <PackingShipping order={order} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Pager
        page={page}
        hasNext={(queue.data?.length ?? 0) > pageSize}
        onChange={setPage}
      />
    </>
  );
}

function PackedOrders() {
  const [page, setPage] = useState(0);
  const invalidate = useInvalidatePacking();
  const packed = useQuery({
    queryKey: ['packed-orders', page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_packed_orders', { p_offset: page * pageSize })
        .abortSignal(signal);
      if (error) throw new Error('Could not read packed orders.');
      return data.map((order) => ({
        ...order,
        items: packedItemsSchema.parse(order.items),
      }));
    },
  });
  const undo = useMutation({
    async mutationFn(orderId: string) {
      const { error } = await getSupabaseClient().rpc('unpack_order', {
        p_order_id: orderId,
      });
      if (error) throw new Error(packingError(error.message));
    },
    async onSuccess() {
      await invalidate();
      toast.success('Packing dibatalkan. Barang kembali ke stok rak.');
    },
    onError(error) {
      toast.error(error.message);
    },
  });
  const rows = packed.data?.slice(0, pageSize) ?? [];

  return (
    <>
      <LoadState query={packed} empty={packed.isSuccess && rows.length === 0} />
      {rows.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.map((order) => (
            <li key={order.id} className="flex flex-wrap items-start gap-3 p-4">
              <div className="min-w-40 flex-1 space-y-1 wrap-anywhere">
                <p className="font-semibold">
                  Pesanan {order.external_order_id}
                </p>
                <p className="text-sm text-muted-foreground">
                  {platformName(order.platform)} · {order.store_name}
                  {order.platform !== 'manual' &&
                    ` · status ${order.source_status}`}
                </p>
                {order.items.map((item) => (
                  <p key={item.sku} className="text-sm">
                    {item.product}{' '}
                    <span className="text-muted-foreground">({item.sku})</span>{' '}
                    <b className="tabular-nums">
                      ×{stockNumber.format(item.quantity)}
                    </b>
                  </p>
                ))}
                <p className="text-xs text-muted-foreground">
                  Dipacking {stockDate.format(new Date(order.packed_at))} ·{' '}
                  {order.packed_by_name ?? 'Pengguna WMS'}
                </p>
              </div>
              {order.platform === 'manual' &&
              order.source_status !== 'READY' ? (
                <span className="rounded-md bg-success px-2 py-0.5 text-xs font-semibold text-success-foreground">
                  Sudah diserahkan
                </span>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={undo.isPending}
                  onClick={() => undo.mutate(order.id)}
                >
                  <Undo2 aria-hidden />
                  {undo.isPending && undo.variables === order.id
                    ? 'Membatalkan…'
                    : 'Batalkan packing'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={page}
        hasNext={(packed.data?.length ?? 0) > pageSize}
        onChange={setPage}
      />
    </>
  );
}

export function PackingPage() {
  const [tab, setTab] = useState<Tab>('queue');
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Antrian Packing</h1>
        <p className="text-sm text-muted-foreground">
          Pesanan yang sudah dibayar dan menunggu dikirim, diurutkan dari yang
          paling lama. Stok rak berkurang saat pesanan ditandai sudah dipacking.
        </p>
      </div>
      <ScanPacking />
      <nav aria-label="Tampilan packing" className="flex flex-wrap gap-2">
        {(
          [
            ['queue', 'Menunggu packing'],
            ['packed', 'Sudah dipacking'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={tab === value ? 'default' : 'outline'}
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {label}
          </Button>
        ))}
      </nav>
      {tab === 'queue' ? <PackingQueue /> : <PackedOrders />}
    </div>
  );
}
