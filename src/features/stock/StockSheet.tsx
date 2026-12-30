import { useState, type FormEvent } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { stockDate, stockNumber } from './stock-format';

type MovementKind = Database['public']['Enums']['stock_movement_kind'];
type Kind = Extract<MovementKind, 'receipt' | 'issue' | 'count'>;
export type StockItem = { sku: string; display_name: string; on_hand: number };
type Movement =
  Database['public']['Functions']['get_stock_movements']['Returns'][number];

const kinds: { value: Kind; label: string; hint: string; field: string }[] = [
  {
    value: 'receipt',
    label: 'Masuk',
    hint: 'Barang jadi yang masuk ke rak, misalnya hasil finishing.',
    field: 'Jumlah masuk (pcs)',
  },
  {
    value: 'issue',
    label: 'Keluar',
    hint: 'Barang yang diambil dari rak di luar packing pesanan.',
    field: 'Jumlah keluar (pcs)',
  },
  {
    value: 'count',
    label: 'Opname',
    hint: 'Isi jumlah hasil hitung fisik. Selisihnya dicatat otomatis.',
    field: 'Jumlah hasil hitung (pcs)',
  },
];
const kindLabels: Record<MovementKind, string> = {
  receipt: 'Masuk',
  issue: 'Keluar',
  count: 'Opname',
  pack: 'Packing',
  unpack: 'Batal packing',
  finish: 'Selesai finishing',
  return: 'Retur',
};
const formSchema = z.object({
  quantity: z.coerce
    .number({ error: 'Isi jumlah dengan angka.' })
    .int('Jumlah harus bilangan bulat.')
    .min(0, 'Jumlah tidak boleh negatif.')
    .max(1_000_000, 'Jumlah maksimal 1.000.000 pcs.'),
  note: z.string().trim().max(500, 'Catatan maksimal 500 karakter.'),
});

function saveErrorMessage(message: string | undefined) {
  if (message?.includes('below zero'))
    return 'Jumlah keluar melebihi stok di rak. Periksa jumlahnya atau lakukan opname.';
  if (message?.includes('by component'))
    return 'SKU ini adalah paket. Catat barang masuk pada komponennya.';
  if (message?.includes('not found'))
    return 'SKU ini tidak lagi diproses gudang. Muat ulang halaman.';
  if (message?.includes('access'))
    return 'Akun Anda tidak memiliki akses untuk mencatat stok.';
  return 'Catatan stok gagal disimpan. Periksa koneksi Anda, lalu coba lagi.';
}

function MovementForm({ item }: { item: StockItem }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<Kind>('receipt');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [validation, setValidation] = useState<string>();
  const current = kinds.find((option) => option.value === kind) ?? kinds[0];
  const save = useMutation({
    async mutationFn(value: { quantity: number; note: string }) {
      const { data, error } = await getSupabaseClient()
        .rpc('record_stock_movement', {
          p_sku: item.sku,
          p_kind: kind,
          p_quantity: value.quantity,
          ...(value.note ? { p_note: value.note } : {}),
        })
        .single();
      if (error) throw new Error(saveErrorMessage(error.message));
      return data.stock_on_hand;
    },
    async onSuccess(onHand) {
      setQuantity('');
      setNote('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['stock-levels'] }),
        queryClient.invalidateQueries({
          queryKey: ['stock-movements', item.sku],
        }),
      ]);
      toast.success(
        `Stok ${item.sku} sekarang ${stockNumber.format(onHand)} pcs.`,
      );
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = formSchema.safeParse({ quantity, note });
    let message = result.error?.issues[0]?.message;
    if (result.success && kind !== 'count' && result.data.quantity === 0)
      message = 'Jumlah harus lebih dari 0.';
    if (quantity.trim() === '') message = 'Jumlah wajib diisi.';
    setValidation(message);
    if (result.success && !message) save.mutate(result.data);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div
        role="group"
        aria-label="Jenis catatan stok"
        className="grid grid-cols-3 gap-2"
      >
        {kinds.map((option) => (
          <Button
            key={option.value}
            type="button"
            variant={kind === option.value ? 'default' : 'outline'}
            aria-pressed={kind === option.value}
            onClick={() => {
              // Jumlah dikosongkan agar angka jenis sebelumnya tidak ikut tersimpan.
              if (option.value !== kind) setQuantity('');
              setKind(option.value);
              setValidation(undefined);
              save.reset();
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{current.hint}</p>
      <div className="space-y-2">
        <Label htmlFor="stock-quantity">{current.field}</Label>
        <Input
          id="stock-quantity"
          type="number"
          inputMode="numeric"
          min={kind === 'count' ? 0 : 1}
          step={1}
          value={quantity}
          aria-invalid={Boolean(validation)}
          aria-describedby={validation ? 'stock-form-error' : undefined}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="stock-note">Catatan (opsional)</Label>
        <Input
          id="stock-note"
          value={note}
          maxLength={500}
          placeholder="Misalnya: setoran finishing batch 12"
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {(validation ?? save.error) && (
        <p
          id="stock-form-error"
          role="alert"
          className="text-sm text-danger-foreground"
        >
          {validation ?? save.error?.message}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={save.isPending}>
        {save.isPending
          ? 'Menyimpan…'
          : `Simpan ${current.label.toLowerCase()}`}
      </Button>
    </form>
  );
}

function MovementHistory({ sku }: { sku: string }) {
  const history = useInfiniteQuery({
    queryKey: ['stock-movements', sku],
    initialPageParam: null as Movement | null,
    async queryFn({ pageParam, signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_stock_movements', {
          p_sku: sku,
          ...(pageParam
            ? {
                p_before_recorded_at: pageParam.recorded_at,
                p_before_id: pageParam.id,
              }
            : {}),
        })
        .abortSignal(signal);
      if (error) throw new Error('Could not read stock movements.');
      return data;
    },
    getNextPageParam: (last) => (last.length > 20 ? last[19] : undefined),
  });
  const rows = history.data?.pages.flatMap((page) => page.slice(0, 20)) ?? [];

  return (
    <section aria-labelledby="stock-history-heading" className="space-y-3">
      <h3 id="stock-history-heading" className="font-semibold">
        Riwayat stok
      </h3>
      {history.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat riwayat…
        </p>
      )}
      {history.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-danger-foreground">
            Riwayat gagal dimuat.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void history.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {history.isSuccess && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Belum ada catatan untuk SKU ini.
        </p>
      )}
      {rows.length > 0 && (
        <ol className="divide-y rounded-xl border">
          {rows.map((row) => (
            <li key={row.id} className="space-y-1 p-3 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">
                  {row.kind === 'finish' && row.quantity_delta < 0
                    ? 'Batal finishing'
                    : kindLabels[row.kind]}{' '}
                  <span
                    className={
                      row.quantity_delta < 0
                        ? 'text-danger-foreground tabular-nums'
                        : 'text-success-foreground tabular-nums'
                    }
                  >
                    {row.quantity_delta > 0 ? '+' : ''}
                    {stockNumber.format(row.quantity_delta)}
                  </span>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  Saldo {stockNumber.format(row.balance_after)}
                </span>
              </div>
              {row.kind === 'count' && row.counted_quantity !== null && (
                <p className="text-muted-foreground">
                  Hasil hitung {stockNumber.format(row.counted_quantity)} pcs
                </p>
              )}
              {row.external_order_id && (
                <p className="wrap-anywhere text-muted-foreground">
                  Pesanan {row.external_order_id}
                </p>
              )}
              {row.note && <p className="wrap-anywhere">{row.note}</p>}
              <p className="text-xs text-muted-foreground">
                {stockDate.format(new Date(row.recorded_at))} ·{' '}
                {row.recorded_by_name ?? 'Pengguna WMS'}
              </p>
            </li>
          ))}
        </ol>
      )}
      {history.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Memuat…' : 'Muat riwayat lainnya'}
        </Button>
      )}
    </section>
  );
}

export function StockSheet({
  item,
  onClose,
  returnFocus,
}: {
  item: StockItem | undefined;
  onClose: () => void;
  returnFocus: () => void;
}) {
  // Pertahankan isi panel selama animasi tutup berjalan.
  const [shown, setShown] = useState(item);
  if (item && item !== shown) setShown(item);
  return (
    <Sheet open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        className="w-full gap-0 overflow-y-auto sm:max-w-md"
      >
        {shown && (
          <div className="space-y-6 p-5 pt-6">
            <div className="space-y-1 pr-12 wrap-anywhere">
              <SheetTitle className="text-lg">{shown.sku}</SheetTitle>
            </div>
            <MovementForm key={shown.sku} item={shown} />
            <MovementHistory sku={shown.sku} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
