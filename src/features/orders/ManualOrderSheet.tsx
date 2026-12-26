import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { MasterProductPicker } from '@/features/products/MasterProductPicker';
import { useCreateManualOrder } from './manual-order';

const formSchema = z.object({
  items: z
    .array(
      z.object({
        sku: z.string(),
        quantity: z.coerce
          .number({ error: 'Isi jumlah dengan angka.' })
          .int('Jumlah harus bilangan bulat.')
          .min(1, 'Jumlah minimal 1.')
          .max(9999, 'Jumlah maksimal 9.999.'),
      }),
    )
    .min(1, 'Pilih minimal satu produk.')
    .max(50, 'Satu pesanan maksimal 50 produk.'),
  shipDate: z.string(),
  note: z.string().trim().max(500, 'Catatan maksimal 500 karakter.'),
});

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
    new Date(),
  );

type Entry = { sku: string; product: string; quantity: string };

function ManualOrderForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState<Entry[]>([]);
  const [shipDate, setShipDate] = useState('');
  const [note, setNote] = useState('');
  const [validation, setValidation] = useState<string>();
  const create = useCreateManualOrder(onCreated);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = formSchema.safeParse({ items, shipDate, note });
    const late = shipDate !== '' && shipDate < today();
    setValidation(
      form.error?.issues[0]?.message ??
        (late ? 'Batas kirim tidak boleh sebelum hari ini.' : undefined),
    );
    if (form.success && !late) create.mutate({ requestId, ...form.data });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="space-y-1 pr-12">
        <SheetTitle className="text-lg">Buat pesanan manual</SheetTitle>
        <p className="text-sm text-muted-foreground">
          Untuk pesanan di luar Shopee dan TikTok Shop. Barang yang siap masuk
          antrian packing, dan yang kurang masuk antrian potong. Ambil sendiri
          atau kirim dari gudang dipilih setelah barangnya siap.
        </p>
      </div>

      <MasterProductPicker
        source="manual"
        label="Tambah produk"
        exclude={items.map((item) => item.sku)}
        onPick={(product) =>
          setItems((value) => [
            ...value,
            {
              sku: product.sku,
              product: product.display_name,
              quantity: '1',
            },
          ])
        }
      />
      {items.length > 0 && (
        <ul aria-label="Produk dipesan" className="divide-y rounded-xl border">
          {items.map((item, index) => (
            <li key={item.sku} className="flex items-center gap-2 p-3">
              <div className="min-w-0 flex-1 text-sm wrap-anywhere">
                <p className="font-medium">{item.product}</p>
                <p className="text-xs text-muted-foreground">SKU {item.sku}</p>
              </div>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                aria-label={`Jumlah ${item.product}`}
                className="w-20 shrink-0 text-right"
                value={item.quantity}
                onChange={(event) =>
                  setItems((value) =>
                    value.map((entry, position) =>
                      position === index
                        ? { ...entry, quantity: event.target.value }
                        : entry,
                    ),
                  )
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0"
                aria-label={`Hapus ${item.product}`}
                onClick={() =>
                  setItems((value) =>
                    value.filter((_, position) => position !== index),
                  )
                }
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2">
        <Label htmlFor="manual-ship-date">Batas kirim (opsional)</Label>
        <Input
          id="manual-ship-date"
          type="date"
          min={today()}
          aria-describedby="manual-ship-date-hint"
          value={shipDate}
          onChange={(event) => setShipDate(event.target.value)}
        />
        <p id="manual-ship-date-hint" className="text-sm text-muted-foreground">
          Batas ini ditampilkan ke gudang.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="manual-note">Catatan (opsional)</Label>
        <textarea
          id="manual-note"
          rows={3}
          maxLength={500}
          value={note}
          placeholder="Misalnya: tolong cek kancing cadangannya"
          onChange={(event) => setNote(event.target.value)}
          className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none"
        />
      </div>

      {(validation ?? create.error) && (
        <p role="alert" className="text-sm text-danger-foreground">
          {validation ?? create.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Menyimpan…' : 'Buat pesanan'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={create.isPending}
          onClick={onClose}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}

export function ManualOrderSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(value) => !value && onClose()}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full gap-0 overflow-y-auto sm:max-w-xl"
        // Isian tidak hilang karena ketukan yang tidak sengaja di luar panel.
        onInteractOutside={(event) => event.preventDefault()}
      >
        <div className="p-5 pt-6">
          <ManualOrderForm onClose={onClose} onCreated={onCreated} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
