import { BundleBadge } from '@/components/shared/BundleBadge';
import { Fragment, useState } from 'react';
import { Ban, CalendarClock, ImageIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  groupLabels,
  groupTone,
  matchesOriginal,
  orderDate,
  orderNumber,
  type OrderItem,
} from './order-format';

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

export function OrderItemInfo({
  item,
  compact = false,
}: {
  item: OrderItem;
  compact?: boolean;
}) {
  const sku = item.sku?.toUpperCase();
  const replaced = item.corrected && !matchesOriginal(item);
  return (
    <div className="flex items-start gap-3 text-sm">
      <OrderItemThumbnail key={item.imageUrl} imageUrl={item.imageUrl} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start gap-2">
          {Boolean(item.components?.length) && <BundleBadge />}
          <p className="line-clamp-2 min-w-36 flex-1 font-medium wrap-anywhere">
            {compact ? (
              <strong className="text-base font-bold">
                {sku || 'SKU belum tersedia'}
              </strong>
            ) : (
              item.product
            )}
          </p>
        </div>
        <p className="mt-0.5 text-muted-foreground wrap-anywhere">
          {item.variant ?? 'Tanpa varian'}{' '}
          <strong className="font-semibold text-foreground tabular-nums">
            ×{orderNumber.format(item.quantity)}
          </strong>
        </p>
        {!compact && (
          <p className="text-xs text-muted-foreground wrap-anywhere">
            <strong className="text-sm font-bold text-foreground">
              {sku ? 'SKU ' + sku : 'SKU belum tersedia'}
            </strong>
          </p>
        )}
        {replaced && (
          <p className="mt-1 text-xs wrap-anywhere text-warning-foreground">
            <span className="rounded-md bg-warning px-1.5 py-0.5 font-semibold">
              Dikoreksi
            </span>{' '}
            Asli: {item.originalSku?.toUpperCase() ?? 'tanpa SKU'} ×
            {orderNumber.format(item.originalQuantity ?? 0)}
          </p>
        )}
        {item.components && item.components.length > 0 && (
          <p className="mt-1 text-xs wrap-anywhere">
            {item.contents && (
              <>
                <span className="rounded-md bg-warning px-1.5 py-0.5 font-semibold text-warning-foreground">
                  Isi paket diubah
                </span>{' '}
              </>
            )}
            <span className="text-muted-foreground">Isi paket:</span>{' '}
            {item.components.map((component, index) => (
              <Fragment key={component.sku}>
                {index > 0 && ' · '}
                {compact ? (
                  <strong className="text-sm font-bold">
                    {component.sku.toUpperCase()}
                  </strong>
                ) : (
                  component.product
                )}
                {' ×'}
                {orderNumber.format(component.quantity)}
              </Fragment>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

export function GroupBadge({ group }: { group: string }) {
  return (
    <span
      className={cn(
        'inline-block rounded-md px-2 py-0.5 text-xs font-semibold',
        groupTone[group] ?? 'bg-muted text-muted-foreground',
      )}
    >
      {groupLabels[group] ?? 'Lainnya'}
    </span>
  );
}

/** Permintaan batal dari pembeli yang belum diputuskan seller. Hanya peringatan. */
export function CancelRequestBadge({ requested }: { requested: boolean }) {
  if (!requested) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-danger px-2 py-0.5 text-xs font-semibold text-danger-foreground">
      <Ban aria-hidden className="size-3.5" />
      Pembatalan diajukan
    </span>
  );
}

export function DueBadge({
  status,
  shipBy,
}: {
  status: string | null;
  shipBy: string | null;
}) {
  if (!status || !shipBy) return null;
  return (
    <p className="space-y-1 text-xs text-danger-foreground">
      <span className="inline-flex items-center gap-1 rounded-md bg-danger px-2 py-0.5 font-semibold">
        <CalendarClock aria-hidden className="size-3.5" />
        {status === 'overdue' ? 'Lewat batas kirim' : 'Harus dikirim hari ini'}
      </span>
      <span className="block">
        Batas{' '}
        <time dateTime={shipBy}>{orderDate.format(new Date(shipBy))}</time>
      </span>
    </p>
  );
}
