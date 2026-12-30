import { useId, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera, Check, PackageCheck, ScanBarcode, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ManualDeliveryInfo,
  manualDeliverySchema,
} from '@/features/orders/ManualDelivery';
import { productionStageLabel } from '@/features/production/stages';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { CameraScanner, canScanWithCamera } from './CameraScanner';
import {
  packingError,
  platformName,
  queueItemsSchema,
  sellerItemsSchema,
  useInvalidatePacking,
} from './packing-format';
import {
  PackingShipping,
  shippingReady,
  shippingSchema,
} from './PackingShipping';
import { SellerItems } from './SellerItems';
import { useScanner } from './useScanner';

async function findPackage(code: string) {
  const { data, error } = await getSupabaseClient().rpc(
    'find_packing_package',
    { p_code: code },
  );
  if (error)
    throw new Error(
      error.code === 'PGRST202'
        ? 'Scan resi belum dipasang di server ini.'
        : 'Pencarian gagal. Periksa koneksi Anda, lalu scan lagi.',
    );
  return data.map((order) => {
    const sellerItems = sellerItemsSchema.parse(order.seller_items);
    return {
      ...order,
      delivery: manualDeliverySchema.parse(order.delivery),
      shipping: shippingSchema.parse(order.shipping),
      sellerItems,
      items: [
        ...queueItemsSchema
          .parse(order.items)
          .map((item) => ({ ...item, key: item.sku, bySeller: false })),
        // Barang seller ikut dicocokkan setelah diterima gudang.
        ...sellerItems
          .filter((item) => item.receivedAt)
          .map((item) => ({
            ...item,
            product: item.product ?? 'Produk tanpa nama',
            sku: item.sku ?? '',
            short: 0,
            stage: undefined,
            bySeller: true,
          })),
      ],
    };
  });
}
type PackageOrder = Awaited<ReturnType<typeof findPackage>>[number];
type OpenPackage = { code: string; orders: PackageOrder[] };

const lineKey = (orderId: string, key: string) => `${orderId}:${key}`;

function StateNotice({ order }: { order: PackageOrder }) {
  if (order.state === 'cancelled')
    return (
      <p className="rounded-md bg-danger px-3 py-2 text-sm font-semibold text-danger-foreground">
        Pesanan ini batal. Jangan dikirim.
      </p>
    );
  if (order.state === 'packed')
    return (
      <p className="rounded-md bg-success px-3 py-2 text-sm text-success-foreground">
        Sudah dipacking
        {order.packed_at &&
          ` ${stockDate.format(new Date(order.packed_at))}`}{' '}
        oleh {order.packed_by_name ?? 'pengguna WMS'}.
      </p>
    );
  if (order.state === 'not_waiting')
    return (
      <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
        Pesanan ini tidak sedang menunggu dikirim, jadi tidak bisa dipacking.
      </p>
    );
  if (order.state === 'no_items')
    return (
      <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
        Tidak ada SKU gudang di pesanan ini. Periksa isinya di Daftar Pesanan.
      </p>
    );
  return null;
}

export function ScanPacking() {
  const inputId = useId();
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<OpenPackage | null>(null);
  const [checked, setChecked] = useState<Record<string, number>>({});
  const invalidate = useInvalidatePacking();

  // Pesanan yang batal di paket yang sama tidak ikut disatukan.
  const active = open?.orders.filter((o) => o.state !== 'cancelled') ?? [];
  const waiting = open?.orders.filter((o) => o.state === 'waiting') ?? [];
  const lines = waiting.flatMap((order) =>
    order.items.map((item) => ({
      ...item,
      key: lineKey(order.id, item.key),
    })),
  );
  const total = lines.reduce((sum, line) => sum + line.quantity, 0);
  const done = lines.reduce((sum, line) => sum + (checked[line.key] ?? 0), 0);
  const short = waiting.reduce((sum, order) => sum + order.short_quantity, 0);
  // Paket yang batal atau sudah dipacking tidak punya barang untuk dicocokkan.
  const matching = waiting.length > 0;
  const missing = waiting.flatMap((order) =>
    order.sellerItems.filter((item) => !item.receivedAt),
  ).length;
  const undecided = waiting.some((order) => order.delivery?.method === null);
  const complete = total > 0 && done === total && missing === 0 && !undecided;

  function show(next: OpenPackage | null) {
    setOpen(next);
    setChecked({});
    setMessage('');
  }

  const search = useMutation({
    mutationFn: findPackage,
    onSuccess(orders, code) {
      if (orders.length === 0) {
        setMessage(
          matching
            ? `${code} bukan isi paket ini, dan bukan nomor resi atau pesanan yang dikenal.`
            : `${code} tidak ditemukan. Resi yang baru diatur bisa perlu beberapa menit untuk masuk.`,
        );
        return;
      }
      if (new Set(orders.map((order) => order.store_id)).size > 1) {
        setMessage(
          `${code} dipakai lebih dari satu toko. Buka pesanannya dari antrian di bawah.`,
        );
        return;
      }
      show({ code, orders });
    },
    onError(error) {
      setMessage(error.message);
    },
  });

  const pack = useMutation({
    async mutationFn(orders: PackageOrder[]) {
      // Berurutan dari pesanan terlama, karena stok dibagi menurut urutan itu.
      for (const order of orders) {
        const { error } = await getSupabaseClient().rpc('pack_order', {
          p_order_id: order.id,
        });
        if (error)
          throw new Error(
            `Pesanan ${order.external_order_id}: ${packingError(error.message)}`,
          );
      }
    },
    async onSuccess(_, orders) {
      show(null);
      toast.success(
        orders.length === 1
          ? `Pesanan ${orders[0].external_order_id} ditandai sudah dipacking.`
          : `${orders.length} pesanan dalam satu paket ditandai sudah dipacking.`,
      );
      await invalidate();
    },
    async onError(error) {
      setMessage(error.message);
      await invalidate();
      // Sebagian pesanan mungkin sudah tersimpan, jadi keadaannya dibaca ulang.
      await reload();
    },
  });

  async function reload() {
    if (!open) return;
    const orders = await findPackage(open.code).catch(() => null);
    if (orders?.length) setOpen({ code: open.code, orders });
  }

  function read(raw: string) {
    const code = raw.trim();
    if (!code || search.isPending || pack.isPending) return;
    setMessage('');
    setCamera(false);
    setValue('');
    const sameSku = lines.filter(
      (line) => line.sku.toLowerCase() === code.toLowerCase(),
    );
    if (sameSku.length > 0) {
      const next = sameSku.find(
        (line) => (checked[line.key] ?? 0) < line.quantity,
      );
      if (next)
        setChecked({ ...checked, [next.key]: (checked[next.key] ?? 0) + 1 });
      else setMessage(`Jumlah ${sameSku[0].sku} sudah cukup. Jangan ditambah.`);
      return;
    }
    // Paket yang sudah mulai dicocokkan tidak boleh terganti tanpa sengaja.
    if (open && done > 0) {
      setMessage(
        complete
          ? `Paket ${open.code} belum ditandai dipacking. Tandai atau tutup dulu, lalu scan lagi.`
          : `${code} bukan isi paket ini. Selesaikan atau tutup paket ini sebelum membuka paket lain.`,
      );
      return;
    }
    search.mutate(code);
  }
  useScanner(read);

  function submit(event: FormEvent) {
    event.preventDefault();
    read(value);
  }

  return (
    <section
      aria-label="Scan resi"
      className="space-y-4 rounded-2xl border bg-card p-4"
    >
      <form onSubmit={submit} className="space-y-2">
        <label htmlFor={inputId} className="block font-semibold">
          {matching ? 'Scan SKU barang' : 'Scan resi atau nomor pesanan'}
        </label>
        <div className="flex flex-wrap gap-2">
          <Input
            id={inputId}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={100}
            className="min-w-48 flex-1 sm:max-w-md"
          />
          <Button
            type="submit"
            variant={matching ? 'outline' : 'default'}
            disabled={!value.trim() || search.isPending || pack.isPending}
          >
            <ScanBarcode aria-hidden />
            {search.isPending
              ? 'Mencari…'
              : matching
                ? 'Cocokkan'
                : 'Buka paket'}
          </Button>
          {canScanWithCamera() && !camera && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setCamera(true)}
            >
              <Camera aria-hidden />
              Pakai kamera
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {matching
            ? 'Ketuk barang yang sudah masuk paket, atau scan barcode SKU-nya.'
            : 'Alat scan bisa langsung dipakai tanpa menyentuh kolom ini.'}
        </p>
      </form>
      {camera && (
        <CameraScanner onScan={read} onClose={() => setCamera(false)} />
      )}
      <div role="alert" className="empty:absolute">
        {message && (
          <p className="rounded-md bg-danger px-3 py-2 text-sm font-medium text-danger-foreground wrap-anywhere">
            {message}
          </p>
        )}
      </div>
      {open && (
        <div className="space-y-4 border-t pt-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 wrap-anywhere">
              <h2 className="text-lg font-semibold">Paket {open.code}</h2>
              <p className="text-sm text-muted-foreground">
                {platformName(open.orders[0].platform)} ·{' '}
                {open.orders[0].store_name}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Tutup paket"
              disabled={pack.isPending}
              onClick={() => show(null)}
            >
              <X aria-hidden />
            </Button>
          </div>
          {active.length > 1 && (
            <p className="rounded-md bg-warning px-3 py-2 text-sm font-semibold text-warning-foreground">
              Satukan {active.length} pesanan ini dalam satu paket.
            </p>
          )}
          {open.orders.map((order) => (
            <div key={order.id} className="space-y-2">
              <h3 className="font-semibold wrap-anywhere">
                Pesanan {order.external_order_id}
              </h3>
              <StateNotice order={order} />
              {order.cancel_requested && (
                <p className="rounded-md bg-danger px-3 py-2 text-sm font-semibold text-danger-foreground">
                  Pembatalan diajukan. Pastikan dulu di Seller Center sebelum
                  dipacking atau dikirim.
                </p>
              )}
              {order.state === 'waiting' && order.package_count > 1 && (
                <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
                  Pesanan ini dikirim dalam {order.package_count} paket. Tandai
                  dipacking setelah semua paketnya siap.
                </p>
              )}
              {order.buyer_message && order.state !== 'cancelled' && (
                <p className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground wrap-anywhere">
                  <b>
                    {order.platform === 'manual'
                      ? 'Catatan'
                      : 'Catatan pembeli'}
                    :
                  </b>{' '}
                  {order.buyer_message}
                </p>
              )}
              {order.delivery &&
                (order.state === 'waiting' || order.state === 'packed') && (
                  <ManualDeliveryInfo delivery={order.delivery} />
                )}
              {order.state === 'waiting' && <PackingShipping order={order} />}
              {order.state === 'waiting' && (
                <ul className="divide-y overflow-hidden rounded-xl border">
                  {order.items.map((item) => {
                    const key = lineKey(order.id, item.key);
                    const count = checked[key] ?? 0;
                    const matched = count === item.quantity;
                    return (
                      <li key={item.key}>
                        <button
                          type="button"
                          aria-pressed={matched}
                          disabled={pack.isPending}
                          onClick={() => {
                            setMessage('');
                            setChecked({
                              ...checked,
                              [key]: matched ? 0 : item.quantity,
                            });
                          }}
                          className={cn(
                            'flex min-h-14 w-full items-center gap-3 p-3 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none',
                            matched
                              ? 'bg-success text-success-foreground'
                              : 'hover:bg-accent active:bg-secondary',
                          )}
                        >
                          <ProductPhoto
                            key={item.imageUrl}
                            url={item.imageUrl}
                          />
                          <span className="min-w-0 flex-1 wrap-anywhere">
                            <span className="block font-medium">
                              {item.sku || item.product}
                            </span>
                            <span
                              className={cn(
                                'block text-sm',
                                !matched && 'text-muted-foreground',
                              )}
                            >
                              {[
                                !item.sku && 'SKU belum diisi',
                                item.bySeller && 'Dari seller',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            {item.short > 0 && (
                              <span className="block text-sm text-danger-foreground">
                                Kurang {stockNumber.format(item.short)} pcs di
                                rak · {productionStageLabel(item.stage)}
                              </span>
                            )}
                          </span>
                          <span className="text-lg font-semibold tabular-nums">
                            {stockNumber.format(count)}/
                            {stockNumber.format(item.quantity)}
                          </span>
                          <span
                            aria-hidden
                            className={cn(
                              'grid size-7 shrink-0 place-items-center rounded-full border-2',
                              matched
                                ? 'border-success-foreground bg-success-foreground text-success'
                                : 'border-input',
                            )}
                          >
                            {matched && <Check className="size-4" />}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {order.state === 'waiting' && (
                <SellerItems
                  items={order.sellerItems.filter((item) => !item.receivedAt)}
                  orderId={order.id}
                  onChanged={reload}
                />
              )}
              {order.state === 'no_items' && open.orders.length > 1 && (
                <ul className="list-disc pl-5 text-sm wrap-anywhere">
                  {order.sellerItems.map((item) => (
                    <li key={item.key}>
                      {item.sku || item.product || 'Produk tanpa nama'} ×
                      {stockNumber.format(item.quantity)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {waiting.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={
                  !complete ||
                  short > 0 ||
                  !waiting.every(shippingReady) ||
                  pack.isPending
                }
                onClick={() => pack.mutate(waiting)}
              >
                <PackageCheck aria-hidden />
                {pack.isPending
                  ? 'Menyimpan…'
                  : waiting.length === 1
                    ? 'Tandai sudah dipacking'
                    : `Tandai ${waiting.length} pesanan sudah dipacking`}
              </Button>
              <p role="status" className="text-sm text-muted-foreground">
                {short > 0
                  ? `Stok rak kurang ${stockNumber.format(short)} pcs, jadi paket belum bisa ditandai.`
                  : missing > 0
                    ? `${stockNumber.format(missing)} barang dari seller belum diterima, jadi paket belum bisa ditandai.`
                    : undecided
                      ? 'Cara penyerahan belum dipilih, jadi paket belum bisa ditandai.'
                      : `${stockNumber.format(done)} dari ${stockNumber.format(total)} barang cocok`}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
