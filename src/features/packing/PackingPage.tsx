import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackageCheck, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { productionStageLabel } from '@/features/production/stages';
import { getSupabaseClient } from '@/lib/supabase/client';

type Tab = 'queue' | 'packed';
const pageSize = 50;
const queueItemsSchema = z.array(
  z.object({
    sku: z.string(),
    product: z.string(),
    variant: z.string().nullable(),
    imageUrl: z.string().nullable(),
    quantity: z.number().int(),
    short: z.number().int(),
    stage: z.string().optional(),
  }),
);
const packedItemsSchema = z.array(
  z.object({
    sku: z.string(),
    product: z.string(),
    quantity: z.number().int(),
  }),
);

function platformName(platform: 'shopee' | 'tiktok') {
  return platform === 'shopee' ? 'Shopee' : 'TikTok Shop';
}

function packingError(message: string | undefined) {
  if (message?.includes('not enough'))
    return 'Stok rak belum cukup, atau masih dipakai pesanan yang lebih lama. Pack pesanan lama lebih dulu atau catat barang masuk.';
  if (message?.includes('already packed'))
    return 'Pesanan ini sudah ditandai dipacking.';
  if (message?.includes('not awaiting'))
    return 'Status pesanan sudah berubah dan tidak lagi menunggu dikirim. Muat ulang antrian.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses packing.';
  return 'Perubahan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

function useInvalidatePacking() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      ['packing-queue', 'packed-orders', 'stock-levels', 'stock-movements'].map(
        (key) => queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

function LoadState({
  query,
  empty,
}: {
  query: { isPending: boolean; isError: boolean; refetch: () => unknown };
  empty: boolean;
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
        Tidak ada pesanan di sini.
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

function PackingQueue() {
  const [page, setPage] = useState(0);
  const invalidate = useInvalidatePacking();
  const queue = useQuery({
    queryKey: ['packing-queue', page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_packing_queue', { p_offset: page * pageSize })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the packing queue.');
      return data.map((order) => ({
        ...order,
        items: queueItemsSchema.parse(order.items),
      }));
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
      toast.error(error.message);
    },
  });
  const rows = queue.data?.slice(0, pageSize) ?? [];

  return (
    <>
      <LoadState query={queue} empty={queue.isSuccess && rows.length === 0} />
      {rows.length > 0 && (
        <ul className="space-y-3">
          {rows.map((order) => {
            const ready = order.short_quantity === 0;
            const busy = pack.isPending && pack.variables === order.id;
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
                  </div>
                  <span
                    className={
                      ready
                        ? 'rounded-full bg-success px-3 py-1 text-sm text-success-foreground'
                        : 'rounded-full bg-danger px-3 py-1 text-sm text-danger-foreground'
                    }
                  >
                    {ready
                      ? 'Siap dipacking'
                      : `Kurang ${stockNumber.format(order.short_quantity)} pcs`}
                  </span>
                </div>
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
                <Button
                  type="button"
                  className="w-full sm:w-auto"
                  disabled={!ready || pack.isPending}
                  onClick={() => pack.mutate(order.id)}
                >
                  <PackageCheck aria-hidden />
                  {busy ? 'Menyimpan…' : 'Tandai sudah dipacking'}
                </Button>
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
                  {platformName(order.platform)} · {order.store_name} · status{' '}
                  {order.source_status}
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
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Antrian Packing
        </h1>
        <p className="text-sm text-muted-foreground">
          Pesanan yang sudah dibayar dan menunggu dikirim, diurutkan dari yang
          paling lama. Stok rak berkurang saat pesanan ditandai sudah dipacking.
        </p>
      </div>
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
