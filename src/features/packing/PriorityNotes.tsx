import { useMutation } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { useInvalidatePacking } from './packing-format';
import { priorityError, type PriorityNote } from './priority';

/** Catatan pesanan yang didahulukan atau stoknya dipakai pesanan lain. */
export function PriorityNotes({
  notes,
  orderId,
}: {
  notes: PriorityNote[];
  /** Diisi jika prioritas boleh dibatalkan dari sini. */
  orderId?: string;
}) {
  const invalidate = useInvalidatePacking();
  const cancel = useMutation({
    async mutationFn(id: string) {
      const { error } = await getSupabaseClient().rpc('cancel_order_priority', {
        p_order_id: id,
      });
      if (error) throw new Error(priorityError(error.message));
    },
    onSuccess() {
      toast.success('Prioritas dibatalkan. Stok kembali ke pesanan semula.');
    },
    onError(error) {
      toast.error(error.message);
    },
    onSettled: invalidate,
  });
  if (notes.length === 0) return null;
  const active = notes.filter(
    (note) => note.direction === 'taken' && !note.cancelledAt,
  );
  const together = active.some((note) => note.packageOrders.length > 0);

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {notes.map((note) => (
          <li
            key={note.id}
            className="space-y-1 rounded-md border bg-accent p-3 text-sm text-accent-foreground wrap-anywhere"
          >
            <p className="font-semibold">
              {note.direction === 'taken'
                ? 'Didahulukan memakai stok dari:'
                : 'Stok dipakai pesanan lain yang didahulukan:'}
              {note.cancelledAt && ' (dibatalkan)'}
            </p>
            <ul>
              {note.orders.map((order) => (
                <li key={order.orderId}>
                  <Link
                    to={`/orders?order=${order.orderId}`}
                    className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                  >
                    {order.externalOrderId}
                  </Link>{' '}
                  · {order.storeName} ·{' '}
                  {order.items
                    .map(
                      (item) =>
                        `${item.product} ×${stockNumber.format(item.quantity)}`,
                    )
                    .join(', ')}
                </li>
              ))}
            </ul>
            {note.packageOrders.length > 0 && (
              <p>
                Didahulukan bersama pesanan satu paket:{' '}
                {note.packageOrders.join(', ')}
              </p>
            )}
            <p>Alasan: {note.reason}</p>
            <p className="text-xs">
              {note.byName ?? 'Pengguna WMS'} ·{' '}
              {stockDate.format(new Date(note.createdAt))}
            </p>
          </li>
        ))}
      </ul>
      {orderId && active.length > 0 && (
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate(orderId)}
        >
          <Undo2 aria-hidden />
          {cancel.isPending
            ? 'Membatalkan…'
            : together
              ? 'Batalkan prioritas satu paket'
              : 'Batalkan prioritas'}
        </Button>
      )}
    </div>
  );
}
