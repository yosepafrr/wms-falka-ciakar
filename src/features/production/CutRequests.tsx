import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { stockDate, stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { LoadError } from './PicHome';
import { useCutRequests, useRefreshProduction } from './production-records';
import { GoodsRow, RecordForm, type BoardRow } from './ProductionLists';
import { SkuFields } from './SkuFields';

function AddForm({ onClose }: { onClose: () => void }) {
  const id = useId();
  const refresh = useRefreshProduction();
  const [sku, setSku] = useState('');
  const [quantity, setQuantity] = useState('');
  const add = useMutation({
    async mutationFn(value: { sku: string; quantity: number }) {
      const { error } = await getSupabaseClient().rpc('add_cut_request', {
        p_sku: value.sku,
        p_quantity: value.quantity,
      });
      if (error)
        throw new Error(
          'Antrian potong gagal ditambahkan. Periksa koneksi Anda, lalu coba lagi.',
        );
    },
    async onSuccess() {
      await refresh();
      toast.success('Ditambahkan ke antrian potong.');
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const value = Number(quantity);
  const ready =
    sku !== '' && Number.isInteger(value) && value >= 1 && value <= 100_000;

  return (
    <form
      className="space-y-3 rounded-xl border bg-muted p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !add.isPending) add.mutate({ sku, quantity: value });
      }}
    >
      <SkuFields sku={sku} onChange={setSku}>
        <div className="space-y-1">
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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready || add.isPending}>
          {add.isPending ? 'Menyimpan…' : 'Tambahkan ke antrian'}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Batal
        </Button>
      </div>
    </form>
  );
}

function RemoveButton({ id }: { id: string }) {
  const refresh = useRefreshProduction();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    async mutationFn() {
      const { error } = await getSupabaseClient().rpc('cancel_cut_request', {
        p_id: id,
      });
      if (error)
        throw new Error('Antrian gagal dihapus. Muat ulang, lalu coba lagi.');
    },
    async onSuccess() {
      await refresh();
      toast.success('Antrian potong manual dihapus.');
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Button
      type="button"
      variant={confirming ? 'default' : 'ghost'}
      disabled={remove.isPending}
      onClick={() => (confirming ? remove.mutate() : setConfirming(true))}
      onBlur={() => setConfirming(false)}
    >
      {confirming ? 'Tekan lagi untuk hapus' : 'Hapus antrian'}
    </Button>
  );
}

/** Potong untuk mengisi stok, ditambahkan sendiri di luar kebutuhan pesanan. */
export function CutRequests({ rows }: { rows: BoardRow[] }) {
  const ordered = new Map(rows.map((row) => [row.sku, row.to_cut]));
  const requests = useCutRequests();
  const [adding, setAdding] = useState(false);
  return (
    <section aria-labelledby="stock-cut-heading" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="stock-cut-heading" className="font-semibold">
          Potong untuk stok
        </h2>
        {!adding && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden />
            Tambah potong manual
          </Button>
        )}
      </div>
      {adding && <AddForm onClose={() => setAdding(false)} />}
      {requests.isError && (
        <LoadError onRetry={requests.refetch}>
          Antrian potong manual gagal dimuat.
        </LoadError>
      )}
      {requests.data && requests.data.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {requests.data.map((row) => (
            <GoodsRow
              key={row.id}
              item={row}
              info={
                <span>
                  Perlu dipotong{' '}
                  <b className="text-lg tabular-nums group-data-pic/pic:text-primary">
                    {stockNumber.format(row.remaining)} pcs
                  </b>{' '}
                  <span className="text-muted-foreground">
                    dari {stockNumber.format(row.quantity)} pcs
                  </span>
                  {(ordered.get(row.sku) ?? 0) > 0 && (
                    <span className="block">
                      Pesanan masih butuh{' '}
                      {stockNumber.format(ordered.get(row.sku) ?? 0)} pcs SKU
                      ini. Hasil potong menutup pesanan dulu, sisanya untuk
                      stok.
                    </span>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    Ditambahkan {stockDate.format(new Date(row.created_at))} WIB
                    {row.created_by_name && ` · ${row.created_by_name}`}
                  </span>
                </span>
              }
            >
              <RecordForm
                key={row.remaining}
                sku={row.sku}
                suggested={row.remaining}
                action="cut"
                actionLabel="Catat potong"
                cutRequestId={row.id}
              />
              <RemoveButton id={row.id} />
            </GoodsRow>
          ))}
        </ul>
      )}
    </section>
  );
}
