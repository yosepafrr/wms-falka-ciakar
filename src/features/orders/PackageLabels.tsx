import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  documentUrl,
  fetchLabel,
  invalidateLabels,
  markLabelPrinted,
} from './labels';
import { orderDate, orderNumber, type OrderPackage } from './order-format';

function PackageLabel({
  orderId,
  item,
  canPrint,
}: {
  orderId: string;
  item: OrderPackage;
  canPrint: boolean;
}) {
  const queryClient = useQueryClient();
  const [blockedUrl, setBlockedUrl] = useState<string>();
  const mark = useMutation({
    mutationFn: () => markLabelPrinted(orderId, item.id),
    async onSuccess() {
      setBlockedUrl(undefined);
      await invalidateLabels(queryClient);
    },
    onError(error) {
      toast.error(error.message, {
        action: { label: 'Coba lagi', onClick: () => mark.mutate() },
      });
    },
  });
  const print = useMutation({
    async mutationFn() {
      // Tab dibuka sebelum menunggu data agar tidak diblokir browser.
      const tab = window.open('', '_blank');
      if (tab) {
        tab.document.title = 'Menyiapkan label…';
        tab.document.body.textContent = 'Menyiapkan label…';
      }
      try {
        const url = documentUrl(await fetchLabel(orderId, item.id));
        if (tab) tab.location.href = url;
        return { url, opened: Boolean(tab) };
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
    onSuccess({ url, opened }) {
      if (opened) mark.mutate();
      else setBlockedUrl(url);
    },
    onError(error) {
      toast.error(error.message);
    },
  });
  const printed = item.printCount > 0;

  return (
    <li className="space-y-2 text-sm">
      <div className="space-y-0.5 wrap-anywhere">
        <p className="font-medium">
          {item.trackingNumber ?? 'Resi belum tersedia'}
        </p>
        {item.carrier && (
          <p className="text-xs text-muted-foreground">{item.carrier}</p>
        )}
        <p className="text-xs">
          <span
            className={
              printed
                ? 'rounded-md bg-success px-1.5 py-0.5 font-semibold text-success-foreground'
                : 'rounded-md bg-muted px-1.5 py-0.5 font-semibold text-muted-foreground'
            }
          >
            {printed ? 'Sudah dicetak' : 'Belum dicetak'}
          </span>
          {item.printedAt && (
            <span className="ml-1 text-muted-foreground">
              {item.printCount > 1 &&
                `${orderNumber.format(item.printCount)}× · `}
              {orderDate.format(new Date(item.printedAt))}
            </span>
          )}
        </p>
      </div>
      {item.combinedOrders.length > 0 && (
        <div className="rounded-md bg-warning px-3 pt-2 text-warning-foreground wrap-anywhere">
          <p>Digabung dalam satu paket dengan pesanan:</p>
          <ul className="flex flex-wrap gap-x-4">
            {item.combinedOrders.map((order) => (
              <li key={order.id}>
                <Link
                  to={`/orders?order=${order.id}`}
                  className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                >
                  {order.externalOrderId}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {blockedUrl && (
        <div role="status">
          <p>Browser memblokir tab baru.</p>
          <a
            href={blockedUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
            onClick={() => mark.mutate()}
          >
            Buka dokumen label
          </a>
        </div>
      )}
      {canPrint && !blockedUrl && (
        <Button
          type="button"
          variant="outline"
          disabled={print.isPending || mark.isPending}
          onClick={() => print.mutate()}
        >
          <Printer aria-hidden />
          {print.isPending
            ? 'Menyiapkan…'
            : printed
              ? 'Cetak ulang'
              : 'Cetak label'}
        </Button>
      )}
    </li>
  );
}

export function PackageLabels({
  orderId,
  packages,
  canPrint,
}: {
  orderId: string;
  packages: OrderPackage[];
  canPrint: boolean;
}) {
  if (packages.length === 0) return null;
  return (
    <ul className="space-y-4">
      {packages.map((item) => (
        <PackageLabel
          key={item.id}
          orderId={orderId}
          item={item}
          canPrint={canPrint}
        />
      ))}
    </ul>
  );
}
