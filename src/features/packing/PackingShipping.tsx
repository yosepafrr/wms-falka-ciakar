import { Check, CircleDashed } from 'lucide-react';
import { Link } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const shippingSchema = z
  .object({ arranged: z.boolean(), printed: z.boolean() })
  .nullish()
  .catch(null);

type ShippingOrder = {
  id: string;
  store_id: string;
  external_order_id: string;
  platform: string;
  shipping: z.infer<typeof shippingSchema>;
};

export function shippingReady(order: ShippingOrder) {
  return (
    order.platform === 'manual' ||
    Boolean(order.shipping?.arranged && order.shipping.printed)
  );
}

export function PackingShipping({ order }: { order: ShippingOrder }) {
  if (order.platform === 'manual') return null;
  if (!order.shipping) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1.5 text-sm font-medium text-muted-foreground">
        <CircleDashed aria-hidden className="size-4" />
        Status pengiriman belum tersedia
      </span>
    );
  }
  const arranged = order.shipping.arranged;
  const printed = order.shipping.printed;
  const target = new URLSearchParams({
    focus: order.id,
    search: order.external_order_id,
  });
  if (order.store_id) target.set('store', order.store_id);
  const action = arranged ? 'Cetak resi' : 'Atur pengiriman';
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {[
        {
          done: arranged,
          label: arranged
            ? 'Pengiriman sudah diatur'
            : 'Pengiriman belum diatur',
        },
        {
          done: printed,
          label: printed ? 'Resi sudah dicetak' : 'Resi belum dicetak',
        },
      ].map(({ done, label }) => {
        const Icon = done ? Check : CircleDashed;
        return (
          <span
            key={label}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium',
              done
                ? 'bg-success text-success-foreground'
                : 'bg-warning text-warning-foreground',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </span>
        );
      })}
      {!shippingReady(order) && (
        <Button asChild variant="outline">
          <Link
            to={'/orders?' + target.toString()}
            aria-label={action + ' untuk pesanan ' + order.external_order_id}
          >
            {action}
          </Link>
        </Button>
      )}
    </div>
  );
}
