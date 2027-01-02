import { useMutation } from '@tanstack/react-query';
import { Check, PackageOpen, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  packingError,
  useInvalidatePacking,
  type SellerItem,
} from './packing-format';

/** Barang yang disiapkan seller. Tanpa `orderId`, daftar hanya menampilkan status. */
export function SellerItems({
  items,
  orderId,
  onChanged,
}: {
  items: SellerItem[];
  orderId?: string;
  onChanged?: () => Promise<unknown>;
}) {
  const invalidate = useInvalidatePacking();
  const receive = useMutation({
    async mutationFn(value: { key: string; received: boolean }) {
      if (!orderId) return;
      const { error } = await getSupabaseClient().rpc(
        'set_seller_item_received',
        {
          p_order_id: orderId,
          p_item_key: value.key,
          p_received: value.received,
        },
      );
      if (error) throw new Error(packingError(error.message));
    },
    async onSettled() {
      await Promise.all([invalidate(), onChanged?.()]);
    },
    onError(error) {
      toast.error(error.message);
    },
  });
  if (items.length === 0) return null;

  return (
    <ul aria-label="Barang dari seller" className="divide-y rounded-xl border">
      {items.map((item) => {
        const received = Boolean(item.receivedAt);
        const name = item.sku || item.product || 'Produk tanpa nama';
        return (
          <li key={item.key} className="flex flex-wrap items-center gap-3 p-3">
            <ProductPhoto key={item.imageUrl} url={item.imageUrl} />
            <div className="min-w-40 flex-1 space-y-1 wrap-anywhere">
              <p className="font-medium">{name}</p>
              {!item.sku && (
                <p className="text-sm text-muted-foreground">
                  SKU belum diisi
                  {item.variant ? ` · ${item.variant}` : ''}
                </p>
              )}
              <p className="flex flex-wrap gap-1 text-xs font-semibold">
                <span className="rounded-md bg-accent px-2 py-0.5 text-accent-foreground">
                  Dari seller
                </span>
                {!item.registered && (
                  <span className="rounded-md bg-warning px-2 py-0.5 text-warning-foreground">
                    SKU belum terdaftar
                  </span>
                )}
                {(received || !orderId) && (
                  <span
                    className={
                      received
                        ? 'inline-flex items-center gap-1 rounded-md bg-success px-2 py-0.5 text-success-foreground'
                        : 'rounded-md bg-warning px-2 py-0.5 text-warning-foreground'
                    }
                  >
                    {received && <Check aria-hidden className="size-3.5" />}
                    {item.receivedAt
                      ? `Diterima ${stockDate.format(new Date(item.receivedAt))}`
                      : 'Belum diterima gudang'}
                  </span>
                )}
              </p>
            </div>
            <p className="text-lg font-semibold tabular-nums">
              ×{stockNumber.format(item.quantity)}
            </p>
            {orderId && (
              <Button
                type="button"
                variant={received ? 'ghost' : 'outline'}
                className="w-full sm:w-auto"
                disabled={receive.isPending}
                aria-label={
                  received
                    ? `Batalkan penerimaan ${name}`
                    : `Tandai ${name} sudah diterima`
                }
                onClick={() =>
                  receive.mutate({ key: item.key, received: !received })
                }
              >
                {received ? <Undo2 aria-hidden /> : <PackageOpen aria-hidden />}
                {received ? 'Batalkan' : 'Tandai diterima'}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
