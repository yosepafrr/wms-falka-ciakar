import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Printer, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import type { PDFDocument } from 'pdf-lib';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { runAll } from '@/lib/run-all';
import { fetchLabel, invalidateLabels, markLabelPrinted } from './labels';
import { openPdf, usePrintTransfer, useAndroidPrint } from './print-transfer';
import {
  orderNumber,
  packageKey,
  platformLabels,
  type PackageTarget,
} from './order-format';

type Label = { document: PDFDocument } | { error: string };
type Prepared = { labels: Map<string, Label>; merged: Blob | null };

/** Label yang gagal dilewati agar label lain tetap bisa dicetak. */
async function prepareLabels(
  targets: PackageTarget[],
  previous: Prepared | undefined,
  onProgress: (done: number) => void,
): Promise<Prepared> {
  const { PDFDocument } = await import('pdf-lib');
  const labels = new Map<string, Label>();
  for (const [key, label] of previous?.labels ?? [])
    if ('document' in label) labels.set(key, label);
  onProgress(labels.size);
  await runAll(
    targets.filter((target) => !labels.has(packageKey(target))),
    async (target) => {
      let label: Label;
      try {
        const file = await fetchLabel(target.orderId, target.item.id);
        const bytes = await file.arrayBuffer();
        label = await PDFDocument.load(bytes).then(
          (document) => ({ document }),
          () => ({
            error:
              'Label ini tidak bisa digabung. Cetak dari tombol Cetak label pada pesanannya.',
          }),
        );
      } catch (error) {
        label = {
          error:
            error instanceof Error ? error.message : 'Label gagal diambil.',
        };
      }
      labels.set(packageKey(target), label);
      onProgress(labels.size);
    },
  );

  const merged = await PDFDocument.create();
  // Urutan halaman mengikuti urutan pesanan di daftar.
  for (const target of targets) {
    const label = labels.get(packageKey(target));
    if (!label || !('document' in label)) continue;
    const pages = await merged.copyPages(
      label.document,
      label.document.getPageIndices(),
    );
    for (const page of pages) merged.addPage(page);
  }
  // pdf-lib menambah halaman kosong saat dokumen tanpa halaman disimpan.
  if (merged.getPageCount() === 0) return { labels, merged: null };
  const bytes = await merged.save();
  return {
    labels,
    merged: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
  };
}

function PrintContent({
  targets,
  onClose,
}: {
  targets: PackageTarget[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const app = usePrintTransfer();
  const [progress, setProgress] = useState(0);
  const [blockedUrl, setBlockedUrl] = useState<string>();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const queryKey = ['label-documents', targets.map(packageKey)];
  const prepared = useQuery({
    queryKey,
    queryFn: () =>
      prepareLabels(
        targets,
        queryClient.getQueryData<Prepared>(queryKey),
        setProgress,
      ),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const labels = prepared.data?.labels;
  const ready = targets.filter((target) => {
    const label = labels?.get(packageKey(target));
    return label && 'document' in label;
  });
  const failed = labels ? targets.length - ready.length : 0;
  const reprints = ready.filter(
    (target) => target.item.printCount > 0 && !marked.has(packageKey(target)),
  ).length;

  const mark = useMutation({
    async mutationFn() {
      let failures = 0;
      await runAll(
        ready.filter((target) => !marked.has(packageKey(target))),
        async (target) => {
          try {
            await markLabelPrinted(target.orderId, target.item.id);
            setMarked((current) => new Set(current).add(packageKey(target)));
          } catch {
            failures += 1;
          }
        },
      );
      if (failures)
        throw new Error(
          `Status cetak ${orderNumber.format(failures)} label gagal disimpan.`,
        );
    },
    onSettled: () => invalidateLabels(queryClient),
  });

  function open() {
    if (!prepared.data?.merged) return;
    app.reset();
    const tab = useAndroidPrint ? null : window.open('', '_blank');
    setBlockedUrl(openPdf(prepared.data.merged, tab));
    mark.mutate();
    if (useAndroidPrint)
      void app
        .transfer(prepared.data.merged)
        .catch((error: Error) => toast.error(error.message));
  }

  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto p-5 pt-6">
        <div className="space-y-1 pr-12">
          <SheetTitle className="text-lg">Cetak label</SheetTitle>
          <p className="text-sm text-muted-foreground">
            Saat dibuka, hanya label yang berhasil dibuat ditandai sudah
            dicetak.
          </p>
        </div>
        {prepared.isFetching && (
          <p role="status" className="text-sm text-muted-foreground">
            Menyiapkan label {orderNumber.format(progress)} dari{' '}
            {orderNumber.format(targets.length)}…
          </p>
        )}
        {prepared.isError && (
          <p role="alert" className="text-sm text-danger-foreground">
            Label gagal digabung. Periksa koneksi Anda, lalu coba lagi.
          </p>
        )}
        {!prepared.isFetching && reprints > 0 && (
          <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
            {orderNumber.format(reprints)} label sudah pernah dicetak dan akan
            dicetak ulang.
          </p>
        )}
        {blockedUrl && (
          <div
            role="status"
            className="rounded-md bg-warning px-3 pt-2 text-sm text-warning-foreground"
          >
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
              className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              onClick={() => setBlockedUrl(undefined)}
            >
              Buka PDF
            </a>
          </div>
        )}
        {mark.isError && (
          <div role="alert" className="space-y-2 text-sm">
            <p className="text-danger-foreground">{mark.error.message}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => mark.mutate()}
            >
              Simpan status lagi
            </Button>
          </div>
        )}
        <ul className="divide-y rounded-lg border">
          {targets.map((target) => {
            const key = packageKey(target);
            const label = labels?.get(key);
            const done = marked.has(key);
            return (
              <li key={key} className="space-y-1 p-4 text-sm wrap-anywhere">
                <p className="font-semibold tabular-nums">
                  {target.externalOrderId}
                </p>
                <p className="text-muted-foreground">
                  {platformLabels[target.platform] ?? target.platform}{' '}
                  {target.storeName}
                </p>
                <p>{target.item.trackingNumber ?? 'Resi belum tersedia'}</p>
                {target.item.combinedOrders.length > 0 && (
                  <p>
                    Satu label untuk pesanan yang digabung:{' '}
                    {target.item.combinedOrders
                      .map((order) => order.externalOrderId)
                      .join(', ')}
                  </p>
                )}
                {label && !prepared.isFetching && (
                  <p
                    className={
                      'error' in label
                        ? 'flex gap-2 text-danger-foreground'
                        : 'flex gap-2 text-success-foreground'
                    }
                  >
                    {'error' in label ? (
                      <TriangleAlert aria-hidden className="size-5 shrink-0" />
                    ) : (
                      <CircleCheck aria-hidden className="size-5 shrink-0" />
                    )}
                    {'error' in label
                      ? label.error
                      : done
                        ? 'Ditandai sudah dicetak'
                        : 'Siap dicetak'}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t p-4">
        <Button type="button" variant="outline" onClick={onClose}>
          {marked.size > 0 ? 'Selesai' : 'Batal'}
        </Button>
        {!prepared.isFetching && (failed > 0 || prepared.isError) && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void prepared.refetch()}
          >
            Coba lagi yang gagal
          </Button>
        )}
        {(prepared.isFetching || ready.length > 0) && (
          <Button
            type="button"
            disabled={prepared.isFetching || mark.isPending}
            onClick={open}
          >
            <Printer aria-hidden />
            {prepared.isFetching
              ? 'Menyiapkan…'
              : `${marked.size > 0 ? 'Buka lagi' : 'Buka'} ${orderNumber.format(ready.length)} label`}
          </Button>
        )}
      </div>
    </>
  );
}

export function PrintLabelsSheet({
  targets,
  onClose,
}: {
  targets: PackageTarget[] | null;
  onClose: () => void;
}) {
  // Pertahankan isi panel selama animasi tutup berjalan.
  const [shown, setShown] = useState(targets);
  if (targets && targets !== shown) setShown(targets);
  return (
    <Sheet open={Boolean(targets)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full gap-0 sm:max-w-lg"
      >
        {shown && (
          <PrintContent
            key={shown.map(packageKey).join()}
            targets={shown}
            onClose={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
