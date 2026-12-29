import { Button } from '@/components/ui/button';
import { useAndroidPrint, type usePrintTransfer } from './print-transfer';

export function LabelActions({
  url,
  app,
  onOpenPdf,
}: {
  url: string;
  app: ReturnType<typeof usePrintTransfer>;
  onOpenPdf: () => void;
}) {
  return (
    <div
      role="status"
      className="space-y-3 rounded-md bg-warning p-3 text-sm text-warning-foreground"
    >
      <p>
        {useAndroidPrint
          ? 'Pilih cara membuka label.'
          : 'Browser memblokir tab baru.'}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {app.ready && (
          <Button type="button" disabled={app.sending} onClick={app.openApp}>
            {app.sending ? 'Mengirim label...' : 'Buka Cetak Falka'}
          </Button>
        )}
        <Button asChild variant="outline">
          <a href={url} target="_blank" rel="noreferrer" onClick={onOpenPdf}>
            Buka PDF
          </a>
        </Button>
      </div>
    </div>
  );
}
