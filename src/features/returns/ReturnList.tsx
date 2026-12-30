import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { platformName } from '@/features/packing/packing-format';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  conditions,
  returnError,
  returnReasons,
  useInvalidateReturns,
  type Condition,
  type ReturnEntry,
  type ReturnReason,
} from './returns';

const badgeStyles: Record<Condition, string> = {
  good: 'bg-success text-success-foreground',
  repair: 'bg-warning text-warning-foreground',
  damaged: 'bg-danger text-danger-foreground',
};

function CancelReturn({ entry }: { entry: ReturnEntry }) {
  const [asking, setAsking] = useState(false);
  const invalidate = useInvalidateReturns();
  const cancel = useMutation({
    async mutationFn() {
      const { error } = await getSupabaseClient().rpc('cancel_order_return', {
        p_return_id: entry.id,
      });
      if (error) throw new Error(returnError(error.message));
    },
    async onSuccess() {
      toast.success('Penerimaan retur dibatalkan.');
      await invalidate();
    },
    onError(error) {
      setAsking(false);
      toast.error(error.message);
    },
  });

  if (!asking)
    return (
      <Button type="button" variant="outline" onClick={() => setAsking(true)}>
        <Undo2 aria-hidden />
        Batalkan
      </Button>
    );
  return (
    <div className="w-full space-y-3 rounded-xl border bg-muted p-3">
      <p className="text-sm">
        Batalkan penerimaan ini? Barang yang tadi masuk rak dan finishing akan
        dikurangi lagi.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          {cancel.isPending ? 'Membatalkan…' : 'Ya, batalkan'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={cancel.isPending}
          onClick={() => setAsking(false)}
        >
          Tidak jadi
        </Button>
      </div>
    </div>
  );
}

/**
 * `withOrder` menampilkan nomor pesanan dan tombol batal, untuk halaman Retur.
 * `forSeller` menyembunyikan tombol batal di portal seller.
 */
export function ReturnList({
  entries,
  withOrder = false,
  forSeller = false,
}: {
  entries: ReturnEntry[];
  withOrder?: boolean;
  forSeller?: boolean;
}) {
  return (
    <ul className="divide-y rounded-2xl border bg-card">
      {entries.map((entry) => (
        <li key={entry.id} className="flex flex-wrap items-start gap-3 p-4">
          <div className="min-w-48 flex-1 space-y-2 wrap-anywhere">
            <div>
              <p className="font-semibold">
                {withOrder
                  ? `Pesanan ${entry.external_order_id}`
                  : returnReasons[entry.reason as ReturnReason]}
              </p>
              {withOrder && (
                <p className="text-sm text-muted-foreground">
                  {platformName(entry.platform)} · {entry.store_name} ·{' '}
                  {returnReasons[entry.reason as ReturnReason]}
                </p>
              )}
            </div>
            {entry.items.map((item) => (
              <div
                key={item.key}
                className={cn('text-sm', entry.cancelled_at && 'opacity-70')}
              >
                <p>
                  {forSeller ? item.product : item.sku || item.product}
                  {item.bySeller && (
                    <span className="text-muted-foreground">
                      {' '}
                      {forSeller ? '(barang Anda)' : '(dari seller)'}
                    </span>
                  )}
                </p>
                <p className="mt-1 flex flex-wrap gap-1.5">
                  {conditions
                    .filter(({ key }) => item[key] > 0)
                    .map(({ key, label }) => (
                      <span
                        key={key}
                        className={cn(
                          'rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums',
                          badgeStyles[key],
                        )}
                      >
                        {label} {stockNumber.format(item[key])} pcs
                      </span>
                    ))}
                </p>
                {item.note && <p className="mt-1">{item.note}</p>}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              Diterima {stockDate.format(new Date(entry.received_at))} WIB ·{' '}
              {entry.received_by_name ?? 'Pengguna WMS'}
            </p>
            {entry.cancelled_at && (
              <p className="text-sm font-semibold">
                Dibatalkan {stockDate.format(new Date(entry.cancelled_at))} WIB
                {entry.cancelled_by_name && ` oleh ${entry.cancelled_by_name}`}
              </p>
            )}
          </div>
          {withOrder && !forSeller && !entry.cancelled_at && (
            <CancelReturn entry={entry} />
          )}
        </li>
      ))}
    </ul>
  );
}
