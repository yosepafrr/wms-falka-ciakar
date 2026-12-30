import { useId, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { stockNumber } from '@/features/stock/stock-format';
import { teamQuery } from '@/features/team/team';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  useCancelProduction,
  useRefreshProduction,
} from './production-records';
import type { BoardRow } from './ProductionLists';
import { SkuFields } from './SkuFields';

/** Serahkan potongan yang terlewat dicatat di Antrian potong langsung ke penjahit. */
export function ManualHandoverForm({
  rows,
  onClose,
}: {
  rows: BoardRow[];
  onClose: () => void;
}) {
  const id = useId();
  const refresh = useRefreshProduction();
  const cancel = useCancelProduction();
  const team = useQuery(teamQuery);
  const [sku, setSku] = useState('');
  const [sewer, setSewer] = useState('');
  const [quantity, setQuantity] = useState('');
  const sewers = (team.data ?? [])
    .filter((member) => member.job === 'sewer' && member.active)
    .map((member) => ({ value: member.id, label: member.name }));
  const add = useMutation({
    async mutationFn(value: { sku: string; sewer: string; quantity: number }) {
      const { data, error } = await getSupabaseClient().rpc(
        'add_manual_handover',
        {
          p_sku: value.sku,
          p_worker_id: value.sewer,
          p_quantity: value.quantity,
        },
      );
      if (!error) return data;
      if (error.message.includes('team member'))
        throw new Error(
          'Penjahit yang dipilih sudah tidak aktif. Muat ulang halaman, lalu pilih yang lain.',
        );
      if (error.message.includes('access'))
        throw new Error('Akun Anda tidak memiliki akses produksi.');
      throw new Error(
        'Hanca manual gagal disimpan. Periksa koneksi Anda, lalu coba lagi.',
      );
    },
    async onSuccess(movementId) {
      await refresh();
      toast.success('Hanca manual masuk ke Sedang dijahit.', {
        action: {
          label: 'Batalkan',
          onClick: () => cancel.mutate({ id: movementId, manual: true }),
        },
      });
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const value = Number(quantity);
  const chosen = sewers.some((option) => option.value === sewer);
  const ready =
    sku !== '' &&
    chosen &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 100_000;
  const waiting = rows.find((row) => row.sku === sku)?.cut ?? 0;

  return (
    <form
      aria-label="Tambah Hanca Manual"
      className="space-y-3 rounded-xl border bg-muted p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !add.isPending)
          add.mutate({ sku, sewer, quantity: value });
      }}
    >
      <p className="text-sm">
        Untuk potongan yang terlewat dicatat di Antrian potong. Barang langsung
        masuk ke Sedang dijahit, dan antrian potong SKU ini ikut berkurang.
      </p>
      <SkuFields sku={sku} onChange={setSku}>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-sewer`} className="text-xs">
            Penjahit
          </Label>
          <Select
            id={`${id}-sewer`}
            className="w-44"
            value={chosen ? sewer : ''}
            placeholder="Pilih nama"
            disabled={sewers.length === 0}
            options={sewers}
            onValueChange={setSewer}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-quantity`} className="text-xs">
            Jumlah (pcs)
          </Label>
          <Input
            id={`${id}-quantity`}
            type="number"
            inputMode="numeric"
            min={1}
            className="w-24"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>
      </SkuFields>
      {waiting > 0 && (
        <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
          Sudah ada {stockNumber.format(waiting)} pcs potongan {sku} di Antrian
          jahit. Kalau potongan itu yang diserahkan, pakai tombol di daftarnya
          agar tidak tercatat dua kali.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready || add.isPending}>
          {add.isPending ? 'Menyimpan…' : 'Serahkan ke penjahit'}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Batal
        </Button>
      </div>
    </form>
  );
}
