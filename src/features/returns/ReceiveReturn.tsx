import { useId, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera, ScanBarcode, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  CameraScanner,
  canScanWithCamera,
} from '@/features/packing/CameraScanner';
import { platformName } from '@/features/packing/packing-format';
import { useScanner } from '@/features/packing/useScanner';
import { findReturnOrders, type ReturnOrder } from './returns';
import { ReturnForm } from './ReturnForm';

const notices: Record<string, string> = {
  not_shipped:
    'Pesanan ini belum dikirim. Kalau sudah dipacking, batalkan packing-nya di Antrian Packing supaya barangnya kembali ke rak.',
  no_items:
    'Tidak ada barang gudang di pesanan ini. Kembalikan paketnya ke seller.',
  done: 'Semua barang pesanan ini sudah diterima kembali.',
};

export function ReceiveReturn() {
  const inputId = useId();
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<{ code: string; orders: ReturnOrder[] }>();
  /** Pesanan yang pemeriksaannya sudah dimulai tetapi belum disimpan. */
  const [started, setStarted] = useState<string[]>([]);

  function show(next: typeof open) {
    setOpen(next);
    setStarted([]);
    setMessage('');
  }

  const search = useMutation({
    mutationFn: findReturnOrders,
    onSuccess(orders, code) {
      if (orders.length === 0)
        setMessage(
          `${code} tidak ditemukan. Kalau data returnya belum masuk dari marketplace, pakai nomor pesanannya.`,
        );
      else if (new Set(orders.map((order) => order.store_id)).size > 1)
        setMessage(
          `${code} dipakai lebih dari satu toko. Pakai nomor pesanannya.`,
        );
      else show({ code, orders });
    },
    onError(error) {
      setMessage(error.message);
    },
  });

  function read(raw: string) {
    const code = raw.trim();
    if (!code || search.isPending) return;
    setCamera(false);
    setValue('');
    if (started.length > 0) {
      setMessage(
        `Paket ${open?.code} belum disimpan. Terima atau tutup dulu, lalu scan lagi.`,
      );
      return;
    }
    setMessage('');
    search.mutate(code);
  }
  useScanner(read);

  function submit(event: FormEvent) {
    event.preventDefault();
    read(value);
  }

  async function saved(orderId: string) {
    setStarted((ids) => ids.filter((id) => id !== orderId));
    setMessage('');
    // Paket gabungan bisa memuat pesanan lain yang belum diperiksa.
    if (!open || open.orders.length === 1) return show(undefined);
    const orders = await findReturnOrders(open.code).catch(() => null);
    if (!orders || orders.every((order) => order.state !== 'open'))
      return show(undefined);
    setOpen({ code: open.code, orders });
  }

  return (
    <section
      aria-label="Terima barang"
      className="space-y-4 rounded-2xl border bg-card p-4"
    >
      <form onSubmit={submit} className="space-y-2">
        <label htmlFor={inputId} className="block font-semibold">
          Scan resi retur, resi kirim, atau nomor pesanan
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
            variant={open ? 'outline' : 'default'}
            disabled={!value.trim() || search.isPending}
          >
            <ScanBarcode aria-hidden />
            {search.isPending ? 'Mencari…' : 'Buka paket'}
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
          Alat scan bisa langsung dipakai tanpa menyentuh kolom ini.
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
        <div className="space-y-5 border-t pt-4">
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
              onClick={() => show(undefined)}
            >
              <X aria-hidden />
            </Button>
          </div>
          {open.orders.map((order) => (
            <div key={order.id} className="space-y-3">
              <h3 className="font-semibold wrap-anywhere">
                Pesanan {order.external_order_id}
              </h3>
              {notices[order.state] && (
                <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
                  {notices[order.state]}
                </p>
              )}
              {order.state === 'open' && !order.packed && (
                <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
                  Pesanan ini tidak dipacking lewat WMS, jadi stok raknya dulu
                  tidak ikut berkurang. Setelah barangnya diterima, cocokkan
                  stoknya lewat opname.
                </p>
              )}
              {order.state === 'open' && (
                <ReturnForm
                  // Sisa barang berubah setelah sebagian diterima.
                  key={order.items.map((item) => item.returned).join()}
                  order={order}
                  onChanged={(isStarted) =>
                    setStarted((ids) => [
                      ...ids.filter((id) => id !== order.id),
                      ...(isStarted ? [order.id] : []),
                    ])
                  }
                  onSaved={() => saved(order.id)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
