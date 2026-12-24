import { useState, type FormEvent } from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useSetManualDelivery } from './manual-order';

/** Kosong untuk pesanan marketplace. `method` kosong berarti cara penyerahan belum dipilih. */
export const manualDeliverySchema = z
  .object({
    method: z.enum(['pickup', 'ship']).nullable(),
    recipientName: z.string().nullable(),
    recipientPhone: z.string().nullable(),
    recipientAddress: z.string().nullable(),
    paymentMethod: z.enum(['dfod', 'transfer']).nullable(),
  })
  .nullable()
  // Database yang belum memakai migrasi terbaru tidak mengirim kolom ini.
  .default(null);
export type ManualDelivery = NonNullable<z.infer<typeof manualDeliverySchema>>;

const paymentOptions = [
  {
    value: 'dfod',
    label: 'DFOD',
    description: 'Paket dibayar pembeli di tempat.',
  },
  {
    value: 'transfer',
    label: 'Transfer',
    description: 'Seller transfer langsung ke kurir.',
  },
] as const;
const methodOptions = [
  {
    value: 'pickup',
    label: 'Ambil di gudang',
    description: 'Barang diambil langsung ke gudang.',
  },
  {
    value: 'ship',
    label: 'Kirim dari gudang',
    description: 'Gudang mengepak dan menyerahkan paket ke kurir.',
  },
] as const;

const shipSchema = z.object({
  method: z.literal('ship'),
  recipientName: z
    .string()
    .trim()
    .min(1, 'Isi nama penerima.')
    .max(100, 'Nama penerima maksimal 100 karakter.'),
  recipientPhone: z
    .string()
    .transform((value) => value.replace(/[\s().-]/g, ''))
    .pipe(
      z
        .string()
        .regex(
          /^\+?\d{8,15}$/,
          'Nomor telepon harus berisi 8 sampai 15 angka.',
        ),
    ),
  recipientAddress: z
    .string()
    .trim()
    .min(10, 'Tulis alamat lengkap penerima, minimal 10 karakter.')
    .max(500, 'Alamat maksimal 500 karakter.'),
  paymentMethod: z.enum(['dfod', 'transfer'], {
    error: 'Pilih metode pembayaran.',
  }),
});
const formSchema = z.discriminatedUnion(
  'method',
  [z.object({ method: z.literal('pickup') }), shipSchema],
  { error: 'Pilih cara penyerahan.' },
);
export type ManualDeliveryChoice = z.infer<typeof formSchema>;

/** Cara penyerahan beserta data penerima untuk ditulis di paket. */
export function ManualDeliveryInfo({
  delivery,
  waitingText = 'Cara penyerahan belum dipilih. Seller memilihnya di portal, atau gudang memilihnya di detail pesanan.',
}: {
  delivery: ManualDelivery;
  waitingText?: string;
}) {
  if (!delivery.method)
    return (
      <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
        {waitingText}
      </p>
    );
  if (delivery.method === 'pickup')
    return (
      <p className="rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-foreground">
        Diambil di gudang
      </p>
    );
  const payment = paymentOptions.find(
    ({ value }) => value === delivery.paymentMethod,
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        [
          delivery.recipientName,
          delivery.recipientPhone,
          delivery.recipientAddress,
        ].join('\n'),
      );
      toast.success('Data penerima disalin.');
    } catch {
      toast.error('Data penerima gagal disalin.');
    }
  }
  return (
    <div className="space-y-2 rounded-md bg-accent p-3 text-sm text-accent-foreground wrap-anywhere">
      <p className="font-semibold">Kirim dari gudang</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt>Penerima</dt>
        <dd className="font-medium">{delivery.recipientName}</dd>
        <dt>Telepon</dt>
        <dd className="font-medium">{delivery.recipientPhone}</dd>
        <dt>Alamat</dt>
        <dd className="font-medium whitespace-pre-wrap">
          {delivery.recipientAddress}
        </dd>
        <dt>Pembayaran</dt>
        <dd>
          <b>{payment?.label}</b>. {payment?.description}
        </dd>
      </dl>
      <Button type="button" variant="outline" onClick={() => void copy()}>
        <Copy aria-hidden />
        Salin data penerima
      </Button>
    </div>
  );
}

function Choices<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: readonly { value: T; label: string; description: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors duration-150 has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none',
              value === option.value
                ? 'border-primary bg-accent text-accent-foreground ring-1 ring-primary'
                : 'hover:bg-accent',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="mt-1 size-4 shrink-0 accent-primary outline-none"
            />
            <span className="text-sm">
              <span className="block font-semibold">{option.label}</span>
              <span className="block">{option.description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ManualDeliveryForm({
  orderId,
  delivery,
  onDone,
}: {
  orderId: string;
  delivery: ManualDelivery;
  onDone: () => void;
}) {
  const [method, setMethod] = useState(delivery.method);
  const [name, setName] = useState(delivery.recipientName ?? '');
  const [phone, setPhone] = useState(delivery.recipientPhone ?? '');
  const [address, setAddress] = useState(delivery.recipientAddress ?? '');
  const [payment, setPayment] = useState(delivery.paymentMethod);
  const [validation, setValidation] = useState<string>();
  const save = useSetManualDelivery(orderId, () => {
    toast.success('Cara penyerahan disimpan.');
    onDone();
  });
  const fieldId = (field: string) => `delivery-${field}-${orderId}`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = formSchema.safeParse({
      method,
      recipientName: name,
      recipientPhone: phone,
      recipientAddress: address,
      paymentMethod: payment,
    });
    setValidation(form.error?.issues[0]?.message);
    if (form.success) save.mutate(form.data);
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 rounded-xl border bg-card p-4"
    >
      <Choices
        legend="Cara penyerahan"
        name={fieldId('method')}
        options={methodOptions}
        value={method}
        onChange={setMethod}
      />
      {method === 'ship' && (
        <>
          <div className="space-y-2">
            <Label htmlFor={fieldId('name')}>Nama penerima</Label>
            <Input
              id={fieldId('name')}
              autoComplete="off"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={fieldId('phone')}>Nomor telepon</Label>
            <Input
              id={fieldId('phone')}
              type="tel"
              autoComplete="off"
              maxLength={25}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={fieldId('address')}>Alamat penerima</Label>
            <textarea
              id={fieldId('address')}
              rows={3}
              autoComplete="off"
              maxLength={500}
              value={address}
              placeholder="Jalan, nomor rumah, kecamatan, kota, kode pos"
              onChange={(event) => setAddress(event.target.value)}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none"
            />
          </div>
          <Choices
            legend="Metode pembayaran"
            name={fieldId('payment')}
            options={paymentOptions}
            value={payment}
            onChange={setPayment}
          />
        </>
      )}
      {(validation ?? save.error) && (
        <p role="alert" className="text-sm text-danger-foreground">
          {validation ?? save.error?.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Simpan pilihan'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={save.isPending}
          onClick={onDone}
        >
          Kembali
        </Button>
      </div>
    </form>
  );
}
