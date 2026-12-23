import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  MasterProductPicker,
  readableSku,
} from '@/features/products/MasterProductPicker';
import type { OrderItem } from './order-format';
import { reasonSchema, useOrderCorrection } from './order-correction';

const formSchema = z.object({
  sku: z
    .string({ error: 'Pilih produk pengganti.' })
    .min(1, 'Pilih produk pengganti.'),
  quantity: z.coerce
    .number({ error: 'Isi jumlah dengan angka.' })
    .int('Jumlah harus bilangan bulat.')
    .min(1, 'Jumlah minimal 1.')
    .max(9999, 'Jumlah maksimal 9.999.'),
});

export function CorrectionForm({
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
  const [sku, setSku] = useState(item.sku ?? '');
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState<string>();
  const save = useOrderCorrection(orderId, lineKey, onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = formSchema.safeParse({ sku, quantity });
    const note = reasonSchema.safeParse(reason);
    setValidation(
      fields.error?.issues[0]?.message ?? note.error?.issues[0]?.message,
    );
    if (fields.success && note.success)
      save.mutate({ ...fields.data, reason: note.data });
  }

  function revert() {
    const note = reasonSchema.safeParse(reason);
    setValidation(note.error?.issues[0]?.message);
    if (note.success) save.mutate({ reason: note.data });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 rounded-xl border bg-card p-4"
    >
      <p className="text-sm text-muted-foreground">
        Koreksi hanya berlaku di WMS. Data di marketplace tidak berubah.
        {item.contents &&
          ' Isi paket yang sudah diubah akan kembali ke isi bawaan.'}
      </p>
      <p className="text-sm wrap-anywhere">
        SKU yang dikerjakan:{' '}
        <strong>{readableSku(sku) || 'belum dipilih'}</strong>
      </p>
      <MasterProductPicker
        orderId={orderId}
        withBundles
        label="Ganti dengan produk"
        exclude={sku ? [sku] : []}
        onPick={(product) => setSku(product.sku)}
      />
      <div className="space-y-2">
        <Label htmlFor="correction-quantity">Jumlah</Label>
        <Input
          id="correction-quantity"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="correction-reason">Alasan koreksi</Label>
        <Input
          id="correction-reason"
          value={reason}
          maxLength={500}
          placeholder="Misalnya: pembeli minta ganti ukuran lewat chat"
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
          {save.isPending ? 'Menyimpan…' : 'Simpan koreksi'}
        </Button>
        {item.corrected && (
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={revert}
          >
            Kembalikan ke data asli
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
