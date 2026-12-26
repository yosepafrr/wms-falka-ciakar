import { useState, type FormEvent } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  MasterProductPicker,
  readableSku,
  type PickedProduct,
} from '@/features/products/MasterProductPicker';
import { matchesOriginal, orderNumber, type OrderItem } from './order-format';
import { reasonSchema, useOrderCorrection } from './order-correction';

const contentsSchema = z
  .array(
    z.object({
      sku: z.string(),
      kind: z.string().optional(),
      product: z.string(),
      quantity: z.coerce
        .number({ error: 'Isi jumlah dengan angka.' })
        .int('Jumlah harus bilangan bulat.')
        .min(1, 'Jumlah minimal 1.')
        .max(9999, 'Jumlah maksimal 9.999.'),
    }),
  )
  .min(1, 'Paket harus berisi minimal satu barang.')
  .max(20, 'Satu paket maksimal 20 barang.');

type Entry = { sku: string; product: string; quantity: string; kind?: string };

const toEntry = (product: PickedProduct, quantity: string): Entry => ({
  sku: product.sku,
  product: product.display_name,
  kind: product.kind,
  quantity,
});

/** Mengganti isi paket untuk satu baris pesanan tanpa mengubah Produk Master. */
export function BundleContentsForm({
  orderId,
  item,
  lineKey,
  onClose,
}: {
  orderId: string;
  item: OrderItem;
  lineKey: string;
  onClose: () => void;
}) {
  const [contents, setContents] = useState<Entry[]>(() =>
    (item.components ?? []).map((component) => ({
      ...component,
      quantity: String(component.quantity),
    })),
  );
  const [replacing, setReplacing] = useState<string>();
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState<string>();
  const save = useOrderCorrection(
    orderId,
    lineKey,
    onClose,
    'Isi paket untuk pesanan ini disimpan.',
  );
  const quantity = orderNumber.format(item.quantity);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = contentsSchema.safeParse(contents);
    const note = reasonSchema.safeParse(reason);
    const unchanged =
      result.success &&
      result.data.length === item.components?.length &&
      result.data.every((entry) =>
        item.components?.some(
          (old) => old.sku === entry.sku && old.quantity === entry.quantity,
        ),
      );
    setValidation(
      result.error?.issues[0]?.message ??
        (unchanged
          ? 'Isi paket belum diubah.'
          : note.error?.issues[0]?.message),
    );
    if (result.success && note.success && !unchanged && item.sku)
      save.mutate({
        reason: note.data,
        sku: item.sku,
        quantity: item.quantity,
        components: result.data.map((entry) =>
          entry.kind === 'typed'
            ? { name: entry.product, quantity: entry.quantity }
            : entry.kind === 'marked'
              ? { sellerSku: entry.sku, quantity: entry.quantity }
              : { sku: entry.sku, quantity: entry.quantity },
        ),
      });
  }

  function restore() {
    const note = reasonSchema.safeParse(reason);
    setValidation(note.error?.issues[0]?.message);
    if (!note.success || !item.sku) return;
    // Koreksi SKU atau jumlah yang sudah ada tetap dipertahankan.
    save.mutate(
      matchesOriginal(item)
        ? { reason: note.data }
        : { reason: note.data, sku: item.sku, quantity: item.quantity },
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={`Ubah isi paket ${item.product}`}
      className="space-y-4 rounded-xl border bg-card p-4"
    >
      <p className="text-sm text-muted-foreground">
        Hanya berlaku untuk pesanan ini. Isi paket di Kelola Produk dan data di
        marketplace tidak berubah.
        {item.quantity > 1 &&
          ` Jumlah di bawah adalah total untuk ${quantity} paket.`}
      </p>
      <ul className="divide-y rounded-xl border">
        {contents.map((entry) => (
          <li
            key={entry.sku}
            className="flex flex-wrap items-center gap-2 p-3 text-sm"
          >
            <div className="min-w-32 flex-1 wrap-anywhere">
              <p className="font-medium">{entry.product}</p>
              <p className="text-xs text-muted-foreground">
                {[
                  entry.kind !== 'typed' && `SKU ${readableSku(entry.sku)}`,
                  entry.kind && entry.kind !== 'warehouse' && 'Dari seller',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={9999}
                className="w-20"
                aria-label={`Jumlah ${entry.product}`}
                value={entry.quantity}
                onChange={(event) =>
                  setContents(
                    contents.map((other) =>
                      other.sku === entry.sku
                        ? { ...other, quantity: event.target.value }
                        : other,
                    ),
                  )
                }
              />
              <Button
                type="button"
                variant="outline"
                aria-pressed={replacing === entry.sku}
                aria-label={`Ganti ${entry.product}`}
                onClick={() =>
                  setReplacing(replacing === entry.sku ? undefined : entry.sku)
                }
              >
                <ArrowLeftRight aria-hidden />
                Ganti
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Hapus ${entry.product} dari paket`}
                onClick={() => {
                  setContents(
                    contents.filter((other) => other.sku !== entry.sku),
                  );
                  if (replacing === entry.sku) setReplacing(undefined);
                }}
              >
                <X aria-hidden />
              </Button>
            </div>
            {replacing === entry.sku && (
              <div className="basis-full">
                <MasterProductPicker
                  autoFocus
                  orderId={orderId}
                  label={`Ganti ${entry.product} dengan`}
                  exclude={[
                    item.sku ?? '',
                    ...contents.map((other) => other.sku),
                  ]}
                  onPick={(product) => {
                    setContents(
                      contents.map((other) =>
                        other.sku === entry.sku
                          ? toEntry(product, other.quantity)
                          : other,
                      ),
                    );
                    setReplacing(undefined);
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      <MasterProductPicker
        orderId={orderId}
        label="Tambah barang lain (opsional)"
        exclude={[item.sku ?? '', ...contents.map((entry) => entry.sku)]}
        onPick={(product) => setContents([...contents, toEntry(product, '1')])}
      />
      <div className="space-y-2">
        <Label htmlFor="contents-reason">Alasan perubahan</Label>
        <Input
          id="contents-reason"
          value={reason}
          maxLength={500}
          placeholder="Misalnya: catatan pembeli minta celana nomor 35"
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      {(validation ?? save.error) && (
        <p role="alert" className="text-sm text-danger-foreground">
          {validation ?? save.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Simpan isi paket'}
        </Button>
        {item.contents && (
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={restore}
          >
            Kembalikan ke isi bawaan
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          disabled={save.isPending}
          onClick={onClose}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}
