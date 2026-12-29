import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  MessageSquareText,
  PackageOpen,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { useOutletContext, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { Profile } from '@/features/auth/RequireProfile';
import {
  describe,
  isRunning,
  useOrderPullStatus,
} from '@/features/marketplace-stores/order-pull';
import { hasManagementAccess } from '@/features/auth/roles';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { ArrangeShipmentSheet } from './ArrangeShipmentSheet';
import { OrderDetailSheet } from './OrderDetailSheet';
import {
  CancelRequestBadge,
  DueBadge,
  GroupBadge,
  OrderItemInfo,
} from './OrderParts';
import { ManualOrderSheet } from './ManualOrderSheet';
import { PackageLabels } from './PackageLabels';
import { PrintLabelsSheet } from './PrintLabelsSheet';
import { StageTrack } from './StageTrack';
import {
  attentionLabels,
  canArrangeShipment,
  canPrintLabel,
  itemsSchema,
  orderDate,
  orderNumber,
  packagesSchema,
  platformLabels,
  stages,
  type Attention,
  type PackageTarget,
  type Processed,
} from './order-format';

const pageSize = 20;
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

const platformOptions = [
  { value: 'all', label: 'Semua platform' },
  { value: 'shopee', label: 'Shopee' },
  { value: 'tiktok', label: 'TikTok Shop' },
  { value: 'manual', label: 'Manual' },
] as const;
type Platform = (typeof platformOptions)[number]['value'];

const sortOptions = [
  { value: 'newest', label: 'Pesanan terbaru' },
  { value: 'oldest', label: 'Pesanan terlama' },
  { value: 'deadline', label: 'Batas kirim terdekat' },
] as const;
type Sort = (typeof sortOptions)[number]['value'];

type Filters = {
  platform: Platform;
  storeId: string;
  search: string;
  forProcessing: boolean;
  attention?: Attention;
};

function filterArgs(filters: Filters) {
  return {
    p_platform: filters.platform,
    ...(filters.storeId === 'all' ? {} : { p_store_id: filters.storeId }),
    ...(filters.search ? { p_search: filters.search } : {}),
    p_warehouse_only: filters.forProcessing,
    ...(filters.attention ? { p_attention: filters.attention } : {}),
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
    packages: packagesSchema.parse(order.packages),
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

const isArrangeable = (order: Order) =>
  canArrangeShipment(order.source_status) && order.packages.length > 0;

const isPrintable = (order: Order) =>
  canPrintLabel(order.source_status) && order.packages.length > 0;
const isSelectable = (order: Order) =>
  isArrangeable(order) || isPrintable(order);

/** Paket gabungan cukup diproses sekali walau beberapa pesanannya dipilih. */
function packageTargets(orders: Order[]): PackageTarget[] {
  const targets = new Map<string, PackageTarget>();
  for (const order of orders)
    for (const item of order.packages) {
      const key = `${order.store_id}:${item.id}`;
      if (!targets.has(key))
        targets.set(key, {
          orderId: order.id,
          externalOrderId: order.external_order_id,
          platform: order.platform,
          storeName: order.store_name,
          item,
        });
    }
  return [...targets.values()];
}

function CountBadge({ value, active }: { value?: number; active: boolean }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        'rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none',
        active
          ? 'bg-primary text-primary-foreground'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {orderNumber.format(value)}
    </span>
  );
}

function OrderHeader({
  order,
  selected,
  onSelect,
  onOpen,
}: {
  order: Order;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  onOpen: (id: string) => void;
}) {
  async function copyId() {
    try {
      await navigator.clipboard.writeText(order.external_order_id);
      toast.success('ID pesanan disalin.');
    } catch {
      toast.error('ID pesanan gagal disalin.');
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 border-b bg-muted px-4 py-1 sm:flex-nowrap sm:px-5">
      <div className="flex min-w-0 grow basis-full flex-wrap items-center gap-x-3 sm:shrink sm:basis-0 sm:flex-nowrap">
        <div className="flex shrink-0 items-center">
          {isSelectable(order) && (
            <label className="-ml-3 grid size-11 cursor-pointer place-items-center">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                aria-label={`Pilih pesanan ${order.external_order_id}`}
                checked={selected}
                onChange={(event) => onSelect(order.id, event.target.checked)}
              />
            </label>
          )}
          <span className="font-semibold break-all tabular-nums">
            {order.external_order_id}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0 text-muted-foreground"
            aria-label={`Salin ID pesanan ${order.external_order_id}`}
            onClick={() => void copyId()}
          >
            <Copy aria-hidden />
          </Button>
        </div>
        <p className="min-w-0 truncate text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {platformLabels[order.platform] ?? order.platform}
          </span>{' '}
          {order.store_name}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <time
          dateTime={order.ordered_at}
          className="text-sm text-muted-foreground tabular-nums"
        >
          {orderDate.format(new Date(order.ordered_at))}
        </time>
        <Button
          type="button"
          variant="ghost"
          className="text-primary"
          aria-label={`Detail pesanan ${order.external_order_id}`}
          onClick={() => onOpen(order.id)}
        >
          Lihat detail
        </Button>
      </div>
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
        <li key={item.lineKey ?? index}>
          <OrderItemInfo item={item} />
        </li>
      ))}
    </ul>
  );
}

function OrderStatus({ order }: { order: Order }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <GroupBadge group={order.status_group} />
        <CancelRequestBadge requested={order.cancel_requested} />
      </div>
      <DueBadge status={order.due_status} shipBy={order.ship_by} />
      {order.packed_at && (
        <p className="text-xs text-muted-foreground">
          Dipacking {orderDate.format(new Date(order.packed_at))}
        </p>
      )}
      {order.has_buyer_message && (
        <p className="inline-flex items-center gap-1 rounded-md bg-warning px-2 py-0.5 text-xs font-semibold text-warning-foreground">
          <MessageSquareText aria-hidden className="size-3.5" />
          {order.platform === 'manual' ? 'Ada catatan' : 'Ada catatan pembeli'}
        </p>
      )}
    </div>
  );
}

function OrderShipping({
  order,
  onArrange,
}: {
  order: Order;
  onArrange: (orders: Order[]) => void;
}) {
  const service = [order.shipping_service, order.shipping_carrier].filter(
    Boolean,
  );
  return (
    <div className="space-y-2">
      {/* Kurir sudah tertulis di setiap paket. */}
      {order.packages.length === 0 && (
        <p className="text-sm text-muted-foreground wrap-anywhere">
          {service.join(', ') ||
            (order.platform === 'manual'
              ? 'Penyerahan di detail pesanan'
              : 'Pengiriman belum tersedia')}
        </p>
      )}
      <PackageLabels
        orderId={order.id}
        packages={order.packages}
        canPrint={canPrintLabel(order.source_status)}
      />
      {isArrangeable(order) && (
        <Button
          type="button"
          variant="outline"
          aria-label={`Atur pengiriman ${order.external_order_id}`}
          onClick={() => onArrange([order])}
        >
          <Truck aria-hidden />
          Atur pengiriman
        </Button>
      )}
    </div>
  );
}

function SyncButton({ storeId }: { storeId: string }) {
  const status = useOrderPullStatus();
  const jobs =
    status.data?.filter(
      (job) => storeId === 'all' || job.store_id === storeId,
    ) ?? [];
  const active = jobs.some(isRunning);
  const found = jobs.reduce((total, job) => total + job.found_orders, 0);
  const saved = jobs.reduce((total, job) => total + job.saved_orders, 0);
  const failedStores = jobs.filter((job) => job.status === 'failed').length;
  const failedDetails = jobs.reduce(
    (total, job) => total + job.failed_orders,
    0,
  );
  const queryClient = useQueryClient();
  const sync = useMutation({
    async mutationFn() {
      const client = getSupabaseClient();
      let ids = [storeId];
      if (storeId === 'all') {
        const { data, error } = await client
          .from('marketplace_stores')
          .select('id, platform');
        if (error) throw error;
        ids = data
          .filter((store) => store.platform !== 'manual')
          .map((store) => store.id);
      }
      const results = await Promise.all(
        ids.map((id) =>
          client.rpc('request_order_pull', { p_store_id: id, p_days: 3 }),
        ),
      );
      const failed = results.filter((result) => result.error).length;
      if (results.length && results.every((result) => result.data === false)) {
        toast.info('Sinkronisasi untuk toko ini masih berjalan.');
        return { total: 0, failed: 0 };
      }
      return { total: ids.length, failed };
    },
    async onSuccess({ total, failed }) {
      if (!total) return;
      if (failed === total) {
        toast.error('Sinkronisasi gagal dijadwalkan. Coba lagi.');
        return;
      }
      toast.success(
        failed
          ? `Sinkronisasi 3 hari terakhir dijadwalkan untuk ${orderNumber.format(total - failed)} dari ${orderNumber.format(total)} toko.`
          : 'Sinkronisasi pesanan 3 hari terakhir dijadwalkan. Pesanan baru muncul setelah selesai diproses.',
      );
      await queryClient.invalidateQueries({ queryKey: ['order-pull-status'] });
    },
    onError() {
      toast.error('Sinkronisasi gagal dijadwalkan. Coba lagi.');
    },
  });

  return (
    <div className="space-y-1">
      <Button
        type="button"
        disabled={sync.isPending || active}
        onClick={() => sync.mutate()}
      >
        <RefreshCw
          aria-hidden
          className={cn('size-4', sync.isPending && 'animate-spin')}
        />
        {sync.isPending ? 'Menjadwalkan…' : 'Sinkronisasi Data'}
      </Button>
      {jobs.length > 0 && (
        <p role="status" className="text-xs text-muted-foreground">
          {jobs.length === 1
            ? describe(jobs[0])
            : `${active ? 'Memproses' : 'Tersimpan'} ${orderNumber.format(saved)} dari ${orderNumber.format(found)} pesanan${failedDetails ? ', ' + orderNumber.format(failedDetails) + ' gagal' : ''}${failedStores ? '. Gagal menarik data dari ' + orderNumber.format(failedStores) + ' toko.' : ''}`}
        </p>
      )}
    </div>
  );
}

export function OrderList() {
  const { role } = useOutletContext<Profile>();
  const [params, setParams] = useSearchParams();
  const focusId = z.uuid().safeParse(params.get('focus')).data;
  const initialSearch = focusId ? (params.get('search') ?? '') : '';
  const initialStore = focusId
    ? z.uuid().safeParse(params.get('store')).data
    : undefined;
  const [tab, setTab] = useState<Tab>('to_ship');
  const [platform, setPlatform] = useState<Platform>('all');
  const [storeId, setStoreId] = useState(initialStore ?? 'all');
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [forProcessing, setForProcessing] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [arranging, setArranging] = useState<PackageTarget[] | null>(null);
  const [printing, setPrinting] = useState<PackageTarget[] | null>(null);
  const [creating, setCreating] = useState(false);
  // Pesanan yang dibuka tersimpan di alamat agar bisa dituju dari notifikasi.
  const openId = params.get('order');
  // Tahap dan saringan perhatian ada di alamat agar bisa dituju dari dasbor.
  const processed: Processed =
    stages.find((stage) => stage.value === params.get('stage'))?.value ?? 'all';
  const attentionParam = params.get('attention');
  const attention =
    attentionParam && Object.hasOwn(attentionLabels, attentionParam)
      ? (attentionParam as Attention)
      : undefined;
  function setFilterParams(values: { stage?: Processed; attention?: null }) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (values.stage === 'all') next.delete('stage');
        else if (values.stage) next.set('stage', values.stage);
        if (values.attention === null) next.delete('attention');
        return next;
      },
      { replace: true },
    );
    setPage(0);
  }
  function openOrder(id: string | null) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id) next.set('order', id);
        else next.delete('order');
        return next;
      },
      { replace: true },
    );
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const baseFilters: Filters = { platform, storeId, search, forProcessing };
  const filters: Filters = attention
    ? { ...baseFilters, attention }
    : baseFilters;
  const stores = useQuery({
    queryKey: ['order-stores'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .from('marketplace_stores')
        .select('id, display_name, platform')
        .order('display_name')
        .abortSignal(signal);
      if (error) throw new Error('Could not read marketplace stores.');
      // Pesanan manual disaring lewat pilihan platform.
      return data.filter((store) => store.platform !== 'manual');
    },
  });
  const orders = useQuery({
    queryKey: ['marketplace-orders', tab, processed, filters, sort, page],
    queryFn: ({ signal }) =>
      getOrders(tab, processed, filters, sort, page * pageSize, signal),
    refetchInterval: 15_000,
  });
  const counts = useQuery({
    queryKey: ['marketplace-order-counts', baseFilters],
    queryFn: ({ signal }) => getCounts(baseFilters, signal),
    refetchInterval: 15_000,
  });
  // Tab menghitung semua pesanan, sedangkan tahap mengikuti saringan perhatian.
  const stageCounts = useQuery({
    queryKey: ['marketplace-order-counts', filters],
    queryFn: ({ signal }) => getCounts(filters, signal),
    refetchInterval: 15_000,
  });

  const countIn =
    (data: Map<string, number> | undefined) => (groups: readonly string[]) =>
      data
        ? groups.length === 0
          ? [...data.values()].reduce((sum, value) => sum + value, 0)
          : groups.reduce((sum, group) => sum + (data.get(group) ?? 0), 0)
        : undefined;
  const countOf = countIn(counts.data);
  const stageCountOf = countIn(stageCounts.data);
  const activeTab = tabs.find((option) => option.value === tab) ?? tabs[0];
  const activeTotal =
    tab === 'to_ship'
      ? stageCountOf(
          stages
            .filter((stage) => processed === 'all' || stage.value === processed)
            .map((stage) => stage.group),
        )
      : countOf(activeTab.groups);
  const visibleTabs = tabs.filter(
    (option) =>
      option.value !== 'other' || (counts.data?.get('other') ?? 0) > 0,
  );
  const current = orders.data?.slice(0, pageSize) ?? [];
  const hasNext = (orders.data?.length ?? 0) > pageSize;
  const targetId = current.find((order) => order.id === focusId)?.id;
  useEffect(() => {
    if (!targetId) return;
    const row = document.getElementById('order-' + targetId);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [targetId]);
  // Hanya pesanan yang sedang tampil yang ikut diproses.
  const selectable = current.filter(isSelectable);
  const selected = selectable.filter((order) => selection.has(order.id));
  const toArrange = packageTargets(selected.filter(isArrangeable));
  const toPrint = packageTargets(selected.filter(isPrintable));
  function select(id: string, checked: boolean) {
    setSelection((value) => {
      const next = new Set(value);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  /** Pesanan yang masih menunggu aksi lain tetap terpilih setelah panel ditutup. */
  function keepSelected(isRemaining: (order: Order) => boolean) {
    setSelection(
      new Set(selected.filter(isRemaining).map((order) => order.id)),
    );
  }
  const storeOptions = [
    { value: 'all', label: 'Semua toko' },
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Daftar Pesanan</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setCreating(true)}
          >
            <Plus aria-hidden />
            Pesanan manual
          </Button>
          {hasManagementAccess(role) && <SyncButton storeId={storeId} />}
        </div>
        <ManualOrderSheet
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            openOrder(id);
          }}
        />
      </div>

      <nav
        aria-label="Status pesanan"
        className="flex flex-wrap gap-x-1 border-b"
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
                setFilterParams({ stage: 'all', attention: null });
              }}
              className={cn(
                '-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-2.5 text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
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

      {tab === 'to_ship' && (
        <StageTrack
          value={processed}
          countOf={stageCountOf}
          onChange={(stage) => setFilterParams({ stage })}
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Cari ID pesanan, produk, atau resi"
            placeholder="Cari ID, produk, atau resi"
            className="bg-card pl-9"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <Select
          aria-label="Pilih toko"
          className="max-w-56"
          value={storeId}
          options={storeOptions}
          onValueChange={resetPage(setStoreId)}
        />
        <Select
          aria-label="Pilih platform"
          value={platform}
          options={platformOptions}
          onValueChange={(value: Platform) => resetPage(setPlatform)(value)}
        />
        <Select
          aria-label="Urutkan pesanan"
          value={sort}
          options={sortOptions}
          onValueChange={(value: Sort) => resetPage(setSort)(value)}
        />
        <Button
          type="button"
          variant={forProcessing ? 'default' : 'outline'}
          aria-pressed={forProcessing}
          onClick={() => resetPage(setForProcessing)(!forProcessing)}
        >
          Hanya SKU gudang
        </Button>
      </div>

      <section aria-labelledby="orders-heading" className="space-y-3">
        <div className="flex min-h-11 flex-wrap items-center gap-2">
          <h2 id="orders-heading" className="text-base font-semibold">
            {activeTab.label === 'Semua'
              ? 'Semua Pesanan'
              : `Pesanan ${activeTab.label}`}
          </h2>
          {activeTotal !== undefined && (
            <span className="text-sm text-muted-foreground tabular-nums">
              {orderNumber.format(activeTotal)} pesanan
            </span>
          )}
          {attention && (
            <Button
              type="button"
              variant="outline"
              aria-label={`Hapus saringan ${attentionLabels[attention]}`}
              onClick={() => setFilterParams({ attention: null })}
            >
              {attentionLabels[attention]}
              <X aria-hidden />
            </Button>
          )}
        </div>
        {selectable.length > 0 && (
          <div
            className={cn(
              'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-1.5 sm:px-5',
              selected.length > 0 && 'sticky top-2 z-10 shadow-md',
            )}
          >
            <label className="-ml-3 flex min-h-11 cursor-pointer items-center gap-3 pl-3 text-sm font-medium">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={selected.length === selectable.length}
                ref={(input) => {
                  if (input)
                    input.indeterminate =
                      selected.length > 0 &&
                      selected.length < selectable.length;
                }}
                onChange={(event) =>
                  setSelection(
                    new Set(
                      event.target.checked
                        ? selectable.map((order) => order.id)
                        : [],
                    ),
                  )
                }
              />
              {selected.length > 0
                ? `${orderNumber.format(selected.length)} pesanan dipilih`
                : 'Pilih semua di halaman ini'}
            </label>
            <div className="flex flex-wrap gap-2">
              {toArrange.length > 0 && (
                <Button type="button" onClick={() => setArranging(toArrange)}>
                  <Truck aria-hidden />
                  Atur pengiriman {orderNumber.format(toArrange.length)} paket
                </Button>
              )}
              {toPrint.length > 0 && (
                <Button
                  type="button"
                  variant={toArrange.length > 0 ? 'outline' : 'default'}
                  onClick={() => setPrinting(toPrint)}
                >
                  <Printer aria-hidden />
                  Cetak {orderNumber.format(toPrint.length)} label
                </Button>
              )}
            </div>
          </div>
        )}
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
          <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-lg border bg-card px-5 py-8 text-center">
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
          <ul className="space-y-3">
            {current.map((order) => (
              <li
                key={order.id}
                id={'order-' + order.id}
                tabIndex={order.id === targetId ? -1 : undefined}
                className={cn(
                  '@container overflow-hidden rounded-lg border bg-card transition-shadow',
                  order.id === targetId &&
                    'ring-2 ring-primary ring-offset-2 ring-offset-background',
                )}
              >
                {order.id === targetId && (
                  <p className="bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground">
                    Pesanan dari Antrian Packing
                  </p>
                )}
                <OrderHeader
                  order={order}
                  selected={selection.has(order.id)}
                  onSelect={select}
                  onOpen={openOrder}
                />
                <div className="grid gap-4 p-4 sm:px-5 @min-[40rem]:grid-cols-[minmax(0,1fr)_10rem_14rem] @min-[60rem]:grid-cols-[minmax(0,1fr)_13rem_18rem]">
                  <OrderItems order={order} />
                  <OrderStatus order={order} />
                  <OrderShipping
                    order={order}
                    onArrange={(chosen) => setArranging(packageTargets(chosen))}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
        {(hasNext || page > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              Halaman {orderNumber.format(page + 1)}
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
      <ArrangeShipmentSheet
        targets={arranging}
        onClose={() => {
          setArranging(null);
          keepSelected(isPrintable);
        }}
      />
      <PrintLabelsSheet
        targets={printing}
        onClose={() => {
          setPrinting(null);
          keepSelected(isArrangeable);
        }}
      />
      <OrderDetailSheet
        orderId={openId && z.uuid().safeParse(openId).success ? openId : null}
        onClose={() => openOrder(null)}
      />
    </div>
  );
}
