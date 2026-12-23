import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MasterProductPicker } from '@/features/products/MasterProductPicker';
import { useCatalogChange, type CatalogVariant } from './seller-catalog';

const quantitySchema = z.coerce
  .number({ error: 'Isi jumlah dengan angka.' })
  .int('Jumlah harus bilangan bulat.')
  .min(1, 'Jumlah minimal 1.')
  .max(100, 'Jumlah maksimal 100 per paket.');

/** Seller menyebutkan isi satu paket. Gudang menyetujuinya sebelum berlaku. */
export function BundleProposalForm({
  storeId,
  sku,
  variant,
  onClose,
}: {
  storeId: string;
  sku: string;
  variant: CatalogVariant;
  onClose: () => void;
}) {
  const [items, setItems] = useState(() =>
    (variant.components ?? []).map((item) => ({
      ...item,
      quantity: String(item.quantity),
    })),
  );
  const [ownName, setOwnName] = useState('');
  const [validation, setValidation] = useState<string>();
  const save = useCatalogChange(onClose);
  const keyOf = (item: { sku: string | null; name: string }) =>
    item.sku ?? `seller:${item.name.toLowerCase()}`;

  function addOwn() {
    const name = ownName.trim();
    if (!name) return;
    const next = { sku: null, name, quantity: '1' };
    if (items.some((item) => keyOf(item) === keyOf(next))) {
      setValidation(`${name} sudah ada di isi paket.`);
      return;
    }
    setValidation(undefined);
    setItems([...items, next]);
    setOwnName('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const components = [];
    for (const item of items) {
      const quantity = quantitySchema.safeParse(item.quantity);
      if (!quantity.success) {
        setValidation(quantity.error.issues[0]?.message);
        return;
      }
      components.push(
        item.sku
          ? { sku: item.sku, quantity: quantity.data }
          : { name: item.name, quantity: quantity.data },
      );
    }
    if (ownName.trim()) {
      setValidation('Tekan Tambah untuk memasukkan produk Anda ke isi paket.');
      return;
    }
    if (!items.some((item) => item.sku)) {
      setValidation(
        'Tambahkan minimal satu barang gudang. Kalau semuanya milik Anda, pilih Produk saya sendiri.',
      );
      return;
    }
    setValidation(undefined);
    save.mutate({ kind: 'propose', storeId, sku, components });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={`Isi paket ${sku}`}
      className="basis-full space-y-4 rounded-xl border bg-card p-4"
    >
      <p className="text-muted-foreground">
        Sebutkan semua isi untuk 1 paket. Isinya berlaku setelah disetujui
        gudang.
      </p>
      {items.length > 0 && (
        <ul className="divide-y rounded-xl border">
          {items.map((item) => (
            <li
              key={keyOf(item)}
              className="flex flex-wrap items-center gap-2 p-3"
            >
              <div className="min-w-40 flex-1 wrap-anywhere">
                <p className="font-medium">{item.name}</p>
                <p className="text-muted-foreground">
                  {item.sku ? `Barang gudang · SKU ${item.sku}` : 'Barang Anda'}
                </p>
              </div>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                className="w-20"
                aria-label={`Jumlah ${item.name}`}
                value={item.quantity}
                onChange={(event) =>
                  setItems(
                    items.map((other) =>
                      keyOf(other) === keyOf(item)
                        ? { ...other, quantity: event.target.value }
                        : other,
                    ),
                  )
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Hapus ${item.name}`}
                onClick={() =>
                  setItems(
                    items.filter((other) => keyOf(other) !== keyOf(item)),
                  )
                }
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <MasterProductPicker
        source="warehouse"
        label="Tambah barang gudang"
        exclude={items.flatMap((item) => item.sku ?? [])}
        onPick={(product) => {
          setValidation(undefined);
          setItems([
            ...items,
            { sku: product.sku, name: product.display_name, quantity: '1' },
          ]);
        }}
      />
      <div className="space-y-2">
        <Label htmlFor="own-product-name">Tambah barang Anda sendiri</Label>
        <div className="flex gap-2">
          <Input
            id="own-product-name"
            value={ownName}
            maxLength={200}
            autoComplete="off"
            placeholder="Misalnya: Kemeja Batik L"
            onChange={(event) => setOwnName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              addOwn();
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!ownName.trim()}
            onClick={addOwn}
          >
            <Plus aria-hidden />
            Tambah
          </Button>
        </div>
      </div>
      {(validation ?? save.error) && (
        <p role="alert" className="text-danger-foreground">
          {validation ?? save.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Mengirim…' : 'Kirim usulan'}
        </Button>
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
