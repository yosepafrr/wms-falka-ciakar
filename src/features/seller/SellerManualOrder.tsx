import { useState } from 'react';
import { Ban, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ManualCancelForm } from '@/features/orders/ManualCancelForm';
import {
  ManualDeliveryForm,
  ManualDeliveryInfo,
  type ManualDelivery,
} from '@/features/orders/ManualDelivery';

/** Pilihan penyerahan dan pembatalan pesanan manual milik seller. */
export function SellerManualOrder({
  orderId,
  delivery,
  goodsReady,
  waiting,
}: {
  orderId: string;
  delivery: ManualDelivery;
  goodsReady: boolean;
  /** Masih menunggu packing, jadi masih bisa diubah atau dibatalkan. */
  waiting: boolean;
}) {
  const [mode, setMode] = useState<'delivery' | 'cancel' | null>(null);
  const chosen = delivery.method !== null;
  const canChoose = goodsReady || chosen;

  if (!waiting)
    return chosen ? <ManualDeliveryInfo delivery={delivery} /> : null;
  if (mode === 'cancel')
    return <ManualCancelForm orderId={orderId} onDone={() => setMode(null)} />;
  if (mode === 'delivery' && canChoose)
    return (
      <ManualDeliveryForm
        orderId={orderId}
        delivery={delivery}
        onDone={() => setMode(null)}
      />
    );
  return (
    <div className="space-y-3">
      {canChoose && (
        <ManualDeliveryInfo
          delivery={delivery}
          waitingText="Barang siap. Pilih ambil di gudang atau kirim dari gudang agar pesanan bisa dipacking."
        />
      )}
      <div className="flex flex-wrap gap-2">
        {canChoose && (
          <Button
            type="button"
            variant={chosen ? 'outline' : 'default'}
            onClick={() => setMode('delivery')}
          >
            <Truck aria-hidden />
            {chosen ? 'Ubah penyerahan' : 'Pilih cara penyerahan'}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => setMode('cancel')}
        >
          <Ban aria-hidden />
          Batalkan pesanan
        </Button>
      </div>
    </div>
  );
}
