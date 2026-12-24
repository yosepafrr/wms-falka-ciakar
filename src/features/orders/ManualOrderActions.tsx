import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, PackageCheck, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';
import { ManualCancelForm } from './ManualCancelForm';
import {
  ManualDeliveryForm,
  ManualDeliveryInfo,
  manualDeliverySchema,
} from './ManualDelivery';
import { useCloseManualOrder } from './manual-order';
import { orderDate } from './order-format';

type Mode = 'delivery' | 'cancel' | 'complete';

/** Pembuat, cara penyerahan, pembatalan sebelum dipacking, dan penyerahan setelah dipacking. */
export function ManualOrderActions({
  orderId,
  open,
  packed,
}: {
  orderId: string;
  /** Belum selesai dan belum dibatalkan. */
  open: boolean;
  packed: boolean;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const back = () => setMode(null);
  const record = useQuery({
    queryKey: ['order-detail', orderId, 'manual'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_manual_order', { p_order_id: orderId })
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error('Could not read the manual order.');
      return (
        data && { ...data, delivery: manualDeliverySchema.parse(data.delivery) }
      );
    },
  });
  const complete = useCloseManualOrder(orderId, () => {
    back();
    toast.success('Pesanan ditandai sudah diserahkan.');
  });

  const data = record.data;
  const canChoose =
    open && !packed && (data?.goods_ready || data?.delivery?.method);
  return (
    <section className="space-y-3 border-t pt-5">
      <h3 className="font-semibold">Pesanan manual</h3>
      {record.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-danger-foreground">
            Data pesanan manual gagal dimuat.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void record.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {data && (
        <>
          <div className="space-y-1 text-sm text-muted-foreground wrap-anywhere">
            <p>
              Dibuat {data.created_by_name ?? 'Pengguna WMS'},{' '}
              {orderDate.format(new Date(data.created_at))}
            </p>
            {data.delivery_at && (
              <p>
                Penyerahan dipilih {data.delivery_by_name ?? 'Pengguna WMS'},{' '}
                {orderDate.format(new Date(data.delivery_at))}
              </p>
            )}
            {data.closed_at && (
              <p>
                {data.cancel_reason ? 'Dibatalkan' : 'Diserahkan'}{' '}
                {data.closed_by_name ?? 'Pengguna WMS'},{' '}
                {orderDate.format(new Date(data.closed_at))}
              </p>
            )}
            {data.cancel_reason && <p>Alasan: {data.cancel_reason}</p>}
          </div>
          {data.delivery &&
            mode !== 'delivery' &&
            (open || data.delivery.method) && (
              <ManualDeliveryInfo
                delivery={data.delivery}
                waitingText={
                  data.goods_ready
                    ? 'Barang siap. Menunggu pilihan ambil di gudang atau kirim dari gudang.'
                    : 'Cara penyerahan dipilih setelah barangnya siap.'
                }
              />
            )}
        </>
      )}
      {!mode && (
        <div className="flex flex-wrap gap-2 empty:hidden">
          {canChoose && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setMode('delivery')}
            >
              <Truck aria-hidden />
              {data?.delivery?.method
                ? 'Ubah penyerahan'
                : 'Pilih cara penyerahan'}
            </Button>
          )}
          {open && packed && (
            <Button type="button" onClick={() => setMode('complete')}>
              <PackageCheck aria-hidden />
              Tandai sudah diserahkan
            </Button>
          )}
          {open && !packed && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setMode('cancel')}
            >
              <Ban aria-hidden />
              Batalkan pesanan
            </Button>
          )}
        </div>
      )}
      {canChoose && mode === 'delivery' && data?.delivery && (
        <ManualDeliveryForm
          orderId={orderId}
          delivery={data.delivery}
          onDone={back}
        />
      )}
      {open && !packed && mode === 'cancel' && (
        <ManualCancelForm orderId={orderId} onDone={back} />
      )}
      {open && packed && mode === 'complete' && (
        <div className="space-y-4 rounded-xl border bg-card p-4">
          <p className="text-sm">
            Barang sudah diserahkan ke kurir, seller, atau pembeli? Setelah ini
            packing-nya tidak bisa dibatalkan.
          </p>
          {complete.error && (
            <p role="alert" className="text-sm text-danger-foreground">
              {complete.error.message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={complete.isPending}
              onClick={() => complete.mutate(undefined)}
            >
              {complete.isPending ? 'Menyimpan…' : 'Ya, sudah diserahkan'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={complete.isPending}
              onClick={back}
            >
              Kembali
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
