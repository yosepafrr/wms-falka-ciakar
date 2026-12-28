import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { fetchLabel, invalidateLabels, markLabelPrinted } from './labels';
import { openPdf, usePrintTransfer, useAndroidPrint } from './print-transfer';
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
  const app = usePrintTransfer();
  const [blockedUrl, setBlockedUrl] = useState<string>();
  const mark = useMutation({
    mutationFn: () => markLabelPrinted(orderId, item.id),
    async onSuccess() {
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
      const tab = useAndroidPrint ? null : window.open('', '_blank');
      if (tab) {
        tab.document.title = 'Menyiapkan label…';
        tab.document.body.textContent = 'Menyiapkan label…';
      }
      try {
        const pdf = await fetchLabel(orderId, item.id);
        mark.mutate();
        setBlockedUrl(openPdf(pdf, tab));
        if (useAndroidPrint) await app.transfer(pdf);
      } catch (error) {
        tab?.close();
        throw error;
      }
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
          <p>
            {useAndroidPrint
              ? 'Pilih cara membuka label.'
              : 'Browser memblokir tab baru.'}
          </p>
          {app.ready && (
            <Button type="button" onClick={app.openApp}>
              Buka Cetak Falka
            </Button>
          )}
          <a
            href={blockedUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
            onClick={() => setBlockedUrl(undefined)}
          >
            Buka PDF
          </a>
        </div>
      )}
      {canPrint && (!blockedUrl || useAndroidPrint) && (
        <Button
          type="button"
          variant="outline"
          disabled={print.isPending || mark.isPending}
          onClick={() => {
            setBlockedUrl(undefined);
            app.reset();
            print.mutate();
          }}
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
