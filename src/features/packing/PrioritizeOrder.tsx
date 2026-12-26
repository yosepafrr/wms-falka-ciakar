import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUpToLine } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { productionStageLabel } from '@/features/production/stages';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { useInvalidatePacking } from './packing-format';
import {
  priorityBlockers,
  priorityError,
  priorityPreviewSchema,
  priorityReasonSchema,
} from './priority';

function PrioritizeForm({
  orderId,
  externalOrderId,
  onClose,
}: {
  orderId: string;
  externalOrderId: string;
  onClose: () => void;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [validation, setValidation] = useState<string>();
  const invalidate = useInvalidatePacking();
  const preview = useQuery({
    queryKey: ['packing-queue', 'priority-preview', orderId],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_priority_preview', { p_order_id: orderId })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the priority preview.');
      return priorityPreviewSchema.parse(data);
    },
  });
  const save = useMutation({
    async mutationFn(note: string) {
      const { error } = await getSupabaseClient().rpc('prioritize_order', {
        p_order_id: orderId,
        p_reason: note,
        // Tanpa pesanan satu paket, parameternya tidak dikirim.
        ...(preview.data?.packageOrders.length ? { p_with_package: true } : {}),
      });
      if (error) throw new Error(priorityError(error.message));
    },
    async onSuccess() {
      toast.success(
        `Pesanan ${[externalOrderId, ...(preview.data?.packageOrders ?? [])].join(', ')} didahulukan dan siap dipacking.`,
      );
      onClose();
      await invalidate();
    },
    onError: () => void preview.refetch(),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview.data?.packageOrders.length && !confirmed) {
      setValidation('Konfirmasi pesanan satu paket lebih dulu.');
      return;
    }
    const note = priorityReasonSchema.safeParse(reason);
    setValidation(note.error?.issues[0]?.message);
    if (note.success) save.mutate(note.data);
  }

  const close = (
    <Button
      type="button"
      variant="ghost"
      disabled={save.isPending}
      onClick={onClose}
    >
      Batal
    </Button>
  );
  if (preview.isPending)
    return (
      <p role="status" className="w-full text-sm text-muted-foreground">
        Memeriksa stok pesanan lain…
      </p>
    );
  if (preview.isError)
    return (
      <div role="alert" className="w-full space-y-3 rounded-xl border p-4">
        <p className="text-sm text-danger-foreground">
          Stok pesanan lain gagal diperiksa. Periksa koneksi Anda, lalu coba
          lagi.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void preview.refetch()}
          >
            Coba lagi
          </Button>
          {close}
        </div>
      </div>
    );

  const { blocker, packageOrders, sources } = preview.data;
  if (blocker)
    return (
      <div className="w-full space-y-3 rounded-xl border p-4">
        <p role="status" className="text-sm">
          {save.error?.message ?? priorityBlockers[blocker]}
        </p>
        <Button type="button" variant="outline" onClick={onClose}>
          Tutup
        </Button>
      </div>
    );

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={`Dahulukan pesanan ${externalOrderId}`}
      className="w-full space-y-4 rounded-xl border p-4"
    >
      {packageOrders.length > 0 && (
        <div className="space-y-2 text-sm wrap-anywhere">
          <p>
            TikTok Shop menaruh pesanan ini satu paket dengan pesanan{' '}
            <b>{packageOrders.join(', ')}</b>, yang juga belum lengkap. Pastikan
            itu bukan pesanan ganda karena pembeli salah klik.
          </p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-primary"
              checked={confirmed}
              onChange={(event) => {
                setConfirmed(event.target.checked);
                setValidation(undefined);
              }}
            />
            Sudah dipastikan, dahulukan semuanya
          </label>
        </div>
      )}
      <div className="space-y-2">
        <p className="font-semibold">Stok diambil dari pesanan ini</p>
        <ul className="space-y-2">
          {sources.map((source) => (
            <li
              key={source.orderId}
              className="space-y-1 rounded-md bg-warning p-3 text-sm text-warning-foreground wrap-anywhere"
            >
              <p className="font-semibold">
                {source.externalOrderId} · {source.storeName}
                {!source.sameStore && ' (toko lain)'}
              </p>
              <p>
                Dipindahkan:{' '}
                {source.items
                  .map(
                    (item) =>
                      `${item.product} ×${stockNumber.format(item.quantity)}`,
                  )
                  .join(', ')}
              </p>
              <p>
                {source.missing.length > 0
                  ? `Belum lengkap karena kurang ${source.missing
                      .map(
                        (item) =>
                          `${item.product} ×${stockNumber.format(item.quantity)} (${productionStageLabel(item.stage)})`,
                      )
                      .join(', ')}`
                  : 'Belum lengkap karena menunggu barang seller'}
              </p>
              <p>
                {source.shipBy
                  ? `Batas kirim ${stockDate.format(new Date(source.shipBy))}`
                  : 'Batas kirim belum tersedia'}
              </p>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          Lanjutkan hanya jika pesanan di atas memang tidak bisa dikirim tepat
          waktu. Barang yang dipindahkan akan masuk kebutuhan produksi untuk
          pesanan itu.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor={reasonId}>Alasan mendahulukan</Label>
        <Input
          id={reasonId}
          value={reason}
          maxLength={500}
          aria-describedby={`${reasonId}-hint`}
          aria-invalid={
            Boolean(validation) && (confirmed || !packageOrders.length)
          }
          placeholder="Misalnya: batas kirim hari ini, celana pesanan lama baru siap besok"
          onChange={(event) => setReason(event.target.value)}
        />
        <p id={`${reasonId}-hint`} className="text-sm text-muted-foreground">
          Seller pesanan di atas dapat membaca alasan ini. Jangan tulis nama
          pembeli atau data toko lain.
        </p>
      </div>
      {(validation ?? save.error) && (
        <p role="alert" className="text-sm text-danger-foreground">
          {validation ?? save.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Dahulukan pesanan'}
        </Button>
        {close}
      </div>
    </form>
  );
}

export function PrioritizeOrder(props: {
  orderId: string;
  externalOrderId: string;
}) {
  const [open, setOpen] = useState(false);
  if (open) return <PrioritizeForm {...props} onClose={() => setOpen(false)} />;
  return (
    <Button
      type="button"
      variant="outline"
      className="w-full sm:w-auto"
      onClick={() => setOpen(true)}
    >
      <ArrowUpToLine aria-hidden />
      Dahulukan pesanan ini
    </Button>
  );
}
