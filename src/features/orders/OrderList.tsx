import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  ImageIcon,
  PackageOpen,
  RefreshCw,
  Search,
  Store,
} from 'lucide-react';
import { useOutletContext } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { Profile } from '@/features/auth/RequireProfile';
import { hasManagementAccess } from '@/features/auth/roles';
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

/** Tab dari kelompok status marketplace (ADR-014). */
const tabs = [
  { value: 'all', label: 'Semua', groups: [] },
  { value: 'unpaid', label: 'Belum Bayar', groups: ['unpaid'] },
  {
    value: 'to_ship',
    label: 'Perlu Dikirim',
    groups: ['ready', 'arranged', 'packed'],
  },
  { value: 'shipped', label: 'Dikirim', groups: ['shipped'] },
  { value: 'completed', label: 'Selesai', groups: ['completed'] },
  { value: 'failed', label: 'Pengantaran Gagal', groups: ['failed'] },
  { value: 'returned', label: 'Pengembalian/Refund', groups: ['returned'] },
  { value: 'cancelled', label: 'Pembatalan', groups: ['cancelled'] },
  { value: 'other', label: 'Lainnya', groups: ['other'] },
] as const;
type Tab = (typeof tabs)[number]['value'];

const processedOptions = [
  { value: 'all', label: 'Semua', group: null },
  { value: 'pending', label: 'Perlu Diproses', group: 'ready' },
  { value: 'done', label: 'Telah Diproses', group: 'arranged' },
  { value: 'packed', label: 'Sudah Dipacking', group: 'packed' },
] as const;
type Processed = (typeof processedOptions)[number]['value'];

const platformOptions = [
  { value: 'all', label: 'Semua' },
  { value: 'shopee', label: 'Shopee' },
  { value: 'tiktok', label: 'TikTok Shop' },
] as const;
type Platform = (typeof platformOptions)[number]['value'];

const sortOptions = [
  { value: 'newest', label: 'Tanggal pesanan (terbaru ke terlama)' },
  { value: 'oldest', label: 'Tanggal pesanan (terlama ke terbaru)' },
] as const;
type Sort = (typeof sortOptions)[number]['value'];

const groupLabels: Record<string, string> = {
  unpaid: 'Belum Bayar',
  ready: 'Perlu Diproses',
  arranged: 'Telah Diproses',
  packed: 'Sudah Dipacking',
  shipped: 'Dikirim',
  completed: 'Selesai',
  failed: 'Pengantaran Gagal',
  returned: 'Pengembalian',
  cancelled: 'Dibatalkan',
  other: 'Lainnya',
};
const groupTone: Record<string, string> = {
  unpaid: 'bg-muted text-muted-foreground',
  ready: 'bg-accent text-accent-foreground',
  arranged: 'bg-accent text-accent-foreground',
  packed: 'bg-success text-success-foreground',
  shipped: 'bg-accent text-accent-foreground',
  completed: 'bg-success text-success-foreground',
  failed: 'bg-danger text-danger-foreground',
  returned: 'bg-danger text-danger-foreground',
  cancelled: 'bg-danger text-danger-foreground',
  other: 'bg-muted text-muted-foreground',
};
const platformLabels: Record<string, string> = {
  shopee: 'Shopee',
  tiktok: 'TikTok Shop',
};

type Filters = {
  platform: Platform;
  storeId: string;
  search: string;
  forProcessing: boolean;
};

function filterArgs(filters: Filters) {
  return {
    p_platform: filters.platform,
    ...(filters.storeId === 'all' ? {} : { p_store_id: filters.storeId }),
    ...(filters.search ? { p_search: filters.search } : {}),
    p_warehouse_only: filters.forProcessing,
  };
}

async function getOrders(
  tab: Tab,
  processed: Processed,
  filters: Filters,
  sort: Sort,
  offset: number,
  signal: AbortSignal,
) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_order_list', {
      p_tab: tab,
      p_processed: processed,
      p_sort: sort,
      p_offset: offset,
      ...filterArgs(filters),
    })
    .abortSignal(signal);
  if (error) throw new Error('Could not read marketplace orders.');
  return data.map((order) => ({
    ...order,
    items: itemsSchema.parse(order.items),
  }));
}
type Order = Awaited<ReturnType<typeof getOrders>>[number];

async function getCounts(filters: Filters, signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_order_group_counts', filterArgs(filters))
    .abortSignal(signal);
  if (error) throw new Error('Could not read order counts.');
  return new Map(data.map((row) => [row.status_group, row.total]));
}

function OrderItemThumbnail({ imageUrl }: { imageUrl?: string | null }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
      {imageUrl && !failed ? (
        <img
          alt=""
          src={imageUrl}
          width={48}
          height={48}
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

function CountBadge({ value, active }: { value?: number; active: boolean }) {
  if (value === undefined) return null;
  return (
    <span
      className={cn(
        'rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none',
        active
          ? 'bg-primary text-primary-foreground'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {number.format(value)}
    </span>
  );
}

function OrderDetail({ order }: { order: Order }) {
  async function copyId() {
    try {
      await navigator.clipboard.writeText(order.external_order_id);
      toast.success('ID pesanan disalin.');
    } catch {
      toast.error('ID pesanan gagal disalin.');
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <span className="font-semibold break-all text-primary">
          {order.external_order_id}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 shrink-0"
          aria-label={`Salin ID pesanan ${order.external_order_id}`}
          onClick={() => void copyId()}
        >
          <Copy aria-hidden className="size-4" />
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        <time dateTime={order.ordered_at}>
          {orderDate.format(new Date(order.ordered_at))}
        </time>
      </p>
      <p className="text-xs text-muted-foreground">
        {order.store_name}{' '}
        <strong className="font-semibold text-foreground">
          {platformLabels[order.platform] ?? order.platform}
        </strong>
      </p>
    </div>
  );
}

function OrderItems({ order }: { order: Order }) {
  if (order.items.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        Rincian produk belum tersedia.
      </p>
    );
  return (
    <ul className="space-y-3">
      {order.items.map((item, index) => (
        <li key={index} className="flex items-start gap-3 text-sm">
          <OrderItemThumbnail key={item.imageUrl} imageUrl={item.imageUrl} />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 font-medium wrap-anywhere">
              {item.product}
            </p>
            <p className="mt-0.5 text-muted-foreground wrap-anywhere">
              {item.variant ?? 'Tanpa varian'}{' '}
              <strong className="font-semibold text-foreground tabular-nums">
                ×{number.format(item.quantity)}
              </strong>
            </p>
            <p className="text-xs text-muted-foreground wrap-anywhere">
              {item.sku ? `SKU ${item.sku}` : 'SKU belum tersedia'}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function OrderStatus({ order }: { order: Order }) {
  return (
    <div className="space-y-1">
      <span
        className={cn(
          'inline-block rounded-md px-2 py-0.5 text-xs font-semibold',
          groupTone[order.status_group] ?? 'bg-muted text-muted-foreground',
        )}
      >
        {groupLabels[order.status_group] ?? 'Lainnya'}
      </span>
      <p className="text-xs text-muted-foreground break-all">
        {order.source_status}
      </p>
      {order.packed_at && (
        <p className="text-xs text-muted-foreground">
          Dipacking {orderDate.format(new Date(order.packed_at))}
        </p>
      )}
    </div>
  );
}

function SyncButton({ storeId }: { storeId: string }) {
  const queryClient = useQueryClient();
  const sync = useMutation({
    async mutationFn() {
      const client = getSupabaseClient();
      let ids = [storeId];
      if (storeId === 'all') {
        const { data, error } = await client
          .from('marketplace_stores')
          .select('id');
        if (error) throw error;
        ids = data.map((store) => store.id);
      }
      const results = await Promise.all(
        ids.map((id) =>
          client.rpc('request_order_pull', { p_store_id: id, p_days: 3 }),
        ),
      );
      const failed = results.filter((result) => result.error).length;
      return { total: ids.length, failed };
    },
    async onSuccess({ total, failed }) {
      if (failed === total) {
        toast.error('Sinkronisasi gagal dijadwalkan. Coba lagi.');
        return;
      }
      toast.success(
        failed
          ? `Sinkronisasi 3 hari terakhir dijadwalkan untuk ${number.format(total - failed)} dari ${number.format(total)} toko.`
          : 'Sinkronisasi pesanan 3 hari terakhir dijadwalkan. Pesanan baru muncul setelah selesai diproses.',
      );
      await queryClient.invalidateQueries({ queryKey: ['order-pull-status'] });
    },
    onError() {
      toast.error('Sinkronisasi gagal dijadwalkan. Coba lagi.');
    },
  });

  return (
    <Button
      type="button"
      disabled={sync.isPending}
      onClick={() => sync.mutate()}
    >
      <RefreshCw
        aria-hidden
        className={cn('size-4', sync.isPending && 'animate-spin')}
      />
      {sync.isPending ? 'Menjadwalkan…' : 'Sinkronisasi Data'}
    </Button>
  );
}

export function OrderList() {
  const { role } = useOutletContext<Profile>();
  const [tab, setTab] = useState<Tab>('to_ship');
  const [processed, setProcessed] = useState<Processed>('all');
  const [platform, setPlatform] = useState<Platform>('all');
  const [storeId, setStoreId] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [forProcessing, setForProcessing] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [page, setPage] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const filters: Filters = { platform, storeId, search, forProcessing };
  const stores = useQuery({
    queryKey: ['order-stores'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .from('marketplace_stores')
        .select('id, display_name, platform')
        .order('display_name')
        .abortSignal(signal);
      if (error) throw new Error('Could not read marketplace stores.');
      return data;
    },
  });
  const orders = useQuery({
    queryKey: ['marketplace-orders', tab, processed, filters, sort, page],
    queryFn: ({ signal }) =>
      getOrders(tab, processed, filters, sort, page * pageSize, signal),
    refetchInterval: 15_000,
  });
  const counts = useQuery({
    queryKey: ['marketplace-order-counts', filters],
    queryFn: ({ signal }) => getCounts(filters, signal),
    refetchInterval: 15_000,
  });

  const countOf = (groups: readonly string[]) =>
    counts.data
      ? groups.length === 0
        ? [...counts.data.values()].reduce((sum, value) => sum + value, 0)
        : groups.reduce((sum, group) => sum + (counts.data.get(group) ?? 0), 0)
      : undefined;
  const activeTab = tabs.find((option) => option.value === tab) ?? tabs[0];
  const activeTotal =
    tab === 'to_ship' && processed !== 'all'
      ? countOf([
          processedOptions.find((option) => option.value === processed)
            ?.group ?? 'ready',
        ])
      : countOf(activeTab.groups);
  const visibleTabs = tabs.filter(
    (option) =>
      option.value !== 'other' || (counts.data?.get('other') ?? 0) > 0,
  );
  const current = orders.data?.slice(0, pageSize) ?? [];
  const hasNext = (orders.data?.length ?? 0) > pageSize;
  const storeOptions = [
    { value: 'all', label: 'Semua Toko' },
    ...(stores.data ?? []).map((store) => ({
      value: store.id,
      label: `${store.display_name} · ${platformLabels[store.platform] ?? store.platform}`,
    })),
  ];

  function resetPage<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setPage(0);
    };
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Daftar Pesanan
          </h1>
          <p className="text-sm text-muted-foreground">
            Kelola dan pantau status pesanan dari semua marketplace.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
          {hasManagementAccess(role) && <SyncButton storeId={storeId} />}
          <div className="relative min-w-56 flex-1 lg:flex-none">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Cari ID pesanan atau produk"
              placeholder="Cari ID atau produk…"
              className="min-h-11 pl-9 lg:w-72"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Store aria-hidden className="size-4 text-muted-foreground" />
            <Select
              aria-label="Pilih toko"
              className="min-w-48 max-w-72"
              value={storeId}
              options={storeOptions}
              onValueChange={resetPage(setStoreId)}
            />
          </div>
        </div>
      </div>

      <nav
        aria-label="Status pesanan"
        className="-mx-1 flex flex-wrap gap-x-1 border-b"
      >
        {visibleTabs.map((option) => {
          const active = tab === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setTab(option.value);
                setProcessed('all');
                setPage(0);
              }}
              className={cn(
                '-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {option.label}
              <CountBadge value={countOf(option.groups)} active={active} />
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div
            role="group"
            aria-label="Platform"
            className="flex flex-wrap items-center gap-2"
          >
            <span className="w-28 text-sm text-muted-foreground">Platform</span>
            {platformOptions.map((option) => (
              <Button
                key={option.value}
                type="button"
                variant={platform === option.value ? 'default' : 'outline'}
                aria-pressed={platform === option.value}
                onClick={() => resetPage(setPlatform)(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          {tab === 'to_ship' && (
            <div
              role="group"
              aria-label="Status packing"
              className="flex flex-wrap items-center gap-2"
            >
              <span className="w-28 text-sm text-muted-foreground">
                Status pesanan
              </span>
              {processedOptions.map((option) => {
                const active = processed === option.value;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    variant={active ? 'default' : 'outline'}
                    aria-pressed={active}
                    onClick={() => resetPage(setProcessed)(option.value)}
                  >
                    {option.label}
                    <span className="rounded-md bg-background/20 px-1.5 text-xs tabular-nums">
                      {countOf(
                        option.group
                          ? [option.group]
                          : ['ready', 'arranged', 'packed'],
                      ) ?? ''}
                    </span>
                  </Button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={forProcessing ? 'default' : 'outline'}
            aria-pressed={forProcessing}
            onClick={() => resetPage(setForProcessing)(!forProcessing)}
          >
            Hanya SKU gudang
          </Button>
          <Select
            aria-label="Urutkan pesanan"
            className="min-w-72"
            value={sort}
            options={sortOptions}
            onValueChange={(value: Sort) => resetPage(setSort)(value)}
          />
        </div>
      </div>

      <section
        aria-labelledby="orders-heading"
        className="overflow-hidden rounded-2xl border bg-card"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
          <h2 id="orders-heading" className="text-base font-semibold">
            {activeTab.label === 'Semua'
              ? 'Semua Pesanan'
              : `Pesanan ${activeTab.label}`}
          </h2>
          {activeTotal !== undefined && (
            <span className="rounded-md bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground tabular-nums">
              {number.format(activeTotal)} pesanan
            </span>
          )}
        </div>
        {orders.isPending && (
          <p role="status" className="p-5 text-sm text-muted-foreground">
            Memuat pesanan…
          </p>
        )}
        {orders.isError && (
          <div className="space-y-3 p-5">
            <p role="alert" className="text-sm text-danger-foreground">
              Pesanan gagal dimuat. Periksa koneksi lalu coba lagi.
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
        {orders.isSuccess && current.length === 0 && (
          <div className="flex min-h-56 flex-col items-center justify-center gap-3 px-5 py-8 text-center">
            <div className="grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
              <PackageOpen aria-hidden className="size-6" />
            </div>
            <p className="text-sm text-muted-foreground">
              {search
                ? `Tidak ada pesanan yang cocok dengan "${search}".`
                : 'Tidak ada pesanan di tampilan ini.'}
            </p>
          </div>
        )}
        {current.length > 0 && (
          <>
            <table className="hidden w-full text-left lg:table">
              <thead className="bg-muted/60 text-xs font-semibold text-muted-foreground">
                <tr>
                  <th scope="col" className="px-6 py-3">
                    Detail Pesanan
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Produk
                  </th>
                  <th scope="col" className="px-6 py-3">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y align-top">
                {current.map((order) => (
                  <tr key={order.id}>
                    <td className="w-64 px-6 py-4">
                      <OrderDetail order={order} />
                    </td>
                    <td className="px-4 py-4">
                      <OrderItems order={order} />
                    </td>
                    <td className="w-48 px-6 py-4">
                      <OrderStatus order={order} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y lg:hidden">
              {current.map((order) => (
                <li key={order.id} className="space-y-3 px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <OrderDetail order={order} />
                    <OrderStatus order={order} />
                  </div>
                  <OrderItems order={order} />
                </li>
              ))}
            </ul>
          </>
        )}
        {(hasNext || page > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 sm:px-6">
            <p className="text-sm text-muted-foreground">
              Halaman {number.format(page + 1)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={page === 0}
                onClick={() => setPage((value) => value - 1)}
              >
                Sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!hasNext || orders.isPending}
                onClick={() => setPage((value) => value + 1)}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
