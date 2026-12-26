import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { PackageCheck, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  claimedItems,
  claimReason,
  conditions,
  returnError,
  returnReasons,
  useInvalidateReturns,
  type Condition,
  type MarketplaceReturn,
  type ReturnItem,
  type ReturnOrder,
  type ReturnReason,
} from './returns';

type Counts = Record<Condition, number> & { note: string };
const noCounts: Counts = { good: 0, repair: 0, damaged: 0, note: '' };
const total = (counts: Counts) => counts.good + counts.repair + counts.damaged;
const needsNote = (counts: Counts) => counts.repair + counts.damaged > 0;

const pressedStyles: Record<Condition, string> = {
  good: 'border-success-foreground bg-success text-success-foreground hover:bg-success hover:text-success-foreground',
  repair:
    'border-warning-foreground bg-warning text-warning-foreground hover:bg-warning hover:text-warning-foreground',
  damaged:
    'border-danger-foreground bg-danger text-danger-foreground hover:bg-danger hover:text-danger-foreground',
};

/** Setiap ketukan menghitung satu barang dengan kondisi itu. */
function ItemConditions({
  item,
  counts,
  disabled,
  onChange,
}: {
  item: ReturnItem;
  counts: Counts;
  disabled: boolean;
  onChange: (counts: Counts) => void;
}) {
  const noteId = useId();
  const left = item.quantity - item.returned;
  const done = total(counts);
  // Barang seller tidak diperbaiki di sini, jadi hanya dicatat kondisinya.
  const options = conditions.filter(
    ({ key }) => key !== 'repair' || !item.bySeller,
  );

  return (
    <li className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <ProductPhoto key={item.imageUrl} url={item.imageUrl} />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="font-medium">{item.product}</p>
          <p className="text-sm text-muted-foreground">
            {item.sku ? `SKU ${item.sku}` : 'SKU belum diisi'}
            {item.variant && ` · ${item.variant}`}
            {item.bySeller && ' · Dari seller'}
          </p>
          {item.returned > 0 && (
            <p className="text-sm text-muted-foreground">
              {stockNumber.format(item.returned)} pcs sudah diterima sebelumnya
            </p>
          )}
        </div>
        <p className="text-lg font-semibold tabular-nums">
          <span className="sr-only">Diperiksa </span>
          {stockNumber.format(done)}/{stockNumber.format(Math.max(0, left))}
        </p>
      </div>
      {left > 0 && (
        <div className="flex flex-wrap gap-2">
          {options.map(({ key, label }) => (
            <Button
              key={key}
              type="button"
              variant="outline"
              aria-pressed={counts[key] > 0}
              // Satu barang bisa langsung berganti kondisi.
              disabled={disabled || (done >= left && left > 1)}
              // Hasil hitungan tetap terbaca walau tombolnya sudah tidak bisa ditekan.
              className={cn(
                counts[key] > 0 && ['disabled:opacity-100', pressedStyles[key]],
              )}
              onClick={() =>
                onChange(
                  left === 1
                    ? { ...noCounts, note: counts.note, [key]: 1 }
                    : { ...counts, [key]: counts[key] + 1 },
                )
              }
            >
              {label}
              {counts[key] > 0 && (
                <span className="tabular-nums">
                  {stockNumber.format(counts[key])}
                </span>
              )}
            </Button>
          ))}
          {done > 0 && (
            <Button
              type="button"
              variant="ghost"
              disabled={disabled}
              aria-label={`Ulangi hitungan ${item.product}`}
              onClick={() => onChange({ ...noCounts, note: counts.note })}
            >
              <RotateCcw aria-hidden />
              Ulangi
            </Button>
          )}
        </div>
      )}
      {needsNote(counts) && (
        <div className="space-y-1">
          <Label htmlFor={noteId}>Kerusakannya</Label>
          <Input
            id={noteId}
            value={counts.note}
            maxLength={200}
            disabled={disabled}
            placeholder="Contoh: kancing lepas"
            onChange={(event) =>
              onChange({ ...counts, note: event.target.value })
            }
          />
        </div>
      )}
    </li>
  );
}

/** Isi pengajuan pembeli, untuk dibandingkan dengan barang yang sampai. */
function ClaimedReturns({
  returns,
  selected,
  disabled,
  onSelect,
}: {
  returns: MarketplaceReturn[];
  selected: string | undefined;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  if (returns.length === 0) return null;
  const describe = (entry: MarketplaceReturn) => (
    <>
      <span className="block font-medium">{claimedItems(entry.items)}</span>
      <span className="block text-sm">
        {[
          entry.trackingNumber && `Resi retur ${entry.trackingNumber}`,
          entry.reason && claimReason(entry.reason),
        ]
          .filter(Boolean)
          .join(' · ') || `Retur ${entry.returnId}`}
      </span>
    </>
  );
  if (returns.length === 1)
    return (
      <div className="rounded-xl bg-muted p-3 wrap-anywhere">
        <p className="text-sm text-muted-foreground">Diajukan pembeli</p>
        {describe(returns[0])}
      </div>
    );
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">Retur yang sedang dibuka</legend>
      <div className="grid gap-2">
        {returns.map((entry) => (
          <Button
            key={entry.id}
            type="button"
            variant="outline"
            aria-pressed={selected === entry.id}
            disabled={disabled}
            className={cn(
              'h-auto justify-start py-2 text-left whitespace-normal wrap-anywhere',
              selected === entry.id &&
                'border-primary bg-accent text-accent-foreground ring-1 ring-primary',
            )}
            onClick={() => onSelect(entry.id)}
          >
            <span>{describe(entry)}</span>
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

export function ReturnForm({
  order,
  onChanged,
  onSaved,
}: {
  order: ReturnOrder;
  /** Memberi tahu bahwa pemeriksaan sudah dimulai. */
  onChanged: (started: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const waiting = order.marketplaceReturns.filter((entry) => !entry.received);
  const returns = waiting.length > 0 ? waiting : order.marketplaceReturns;
  const matched = returns.filter((entry) => entry.matched);
  const [returnId, setReturnId] = useState(
    returns.length === 1
      ? returns[0].id
      : matched.length === 1
        ? matched[0].id
        : undefined,
  );
  const missingReturn = returns.length > 1 && !returnId;
  const [reason, setReason] = useState<ReturnReason | undefined>(
    returns.length > 0 ? 'customer_return' : undefined,
  );
  const [counts, setCounts] = useState<Record<string, Counts>>({});
  const invalidate = useInvalidateReturns();
  const checked = order.items
    .map((item) => ({ ...(counts[item.key] ?? noCounts), item }))
    .filter((entry) => total(entry) > 0);
  const sum = (condition: Condition, bySeller = false) =>
    checked.reduce(
      (value, entry) =>
        entry.item.bySeller === bySeller ? value + entry[condition] : value,
      0,
    );
  const fromSeller = sum('good', true) + sum('damaged', true);
  const missingNote = checked.some(
    (entry) => needsNote(entry) && entry.note.trim().length < 3,
  );

  const save = useMutation({
    async mutationFn(value: ReturnReason) {
      const { error } = await getSupabaseClient().rpc('receive_order_return', {
        p_order_id: order.id,
        p_reason: value,
        p_marketplace_return_id: returnId,
        p_items: checked.map(({ item, good, repair, damaged, note }) => ({
          key: item.key,
          good,
          repair,
          damaged,
          note: note.trim(),
        })),
      });
      if (error) throw new Error(returnError(error.message));
    },
    async onSuccess() {
      toast.success(`Retur pesanan ${order.external_order_id} diterima.`);
      await Promise.all([invalidate(), onSaved()]);
    },
  });

  const summary = [
    sum('good') > 0 && `${stockNumber.format(sum('good'))} pcs masuk stok rak`,
    sum('repair') > 0 &&
      `${stockNumber.format(sum('repair'))} pcs masuk finishing`,
    sum('damaged') > 0 &&
      `${stockNumber.format(sum('damaged'))} pcs tidak masuk stok`,
    fromSeller > 0 &&
      `${stockNumber.format(fromSeller)} pcs untuk dikembalikan ke seller`,
  ].filter(Boolean);
  const hint =
    checked.length === 0
      ? 'Pilih kondisi barang yang sampai. Barang yang tidak ikut kembali dibiarkan kosong.'
      : missingNote
        ? 'Isi alasan untuk barang yang perlu diperbaiki atau tidak layak jual.'
        : missingReturn
          ? 'Pilih retur yang paketnya sedang dibuka.'
          : !reason
            ? 'Pilih alasan paket ini kembali.'
            : `${summary.join(', ')}.`;

  return (
    <div className="space-y-4">
      <ClaimedReturns
        returns={returns}
        selected={returnId}
        disabled={save.isPending}
        onSelect={setReturnId}
      />
      <ul className="divide-y rounded-xl border">
        {order.items.map((item) => (
          <ItemConditions
            key={item.key}
            item={item}
            counts={counts[item.key] ?? noCounts}
            disabled={save.isPending}
            onChange={(next) => {
              const all = { ...counts, [item.key]: next };
              setCounts(all);
              onChanged(Object.values(all).some((entry) => total(entry) > 0));
            }}
          />
        ))}
      </ul>
      <fieldset className="space-y-2">
        <legend className="mb-2 font-semibold">Alasan kembali</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(returnReasons) as ReturnReason[]).map((value) => (
            <Button
              key={value}
              type="button"
              variant={reason === value ? 'default' : 'outline'}
              aria-pressed={reason === value}
              disabled={save.isPending}
              onClick={() => setReason(value)}
            >
              {returnReasons[value]}
            </Button>
          ))}
        </div>
      </fieldset>
      {save.isError && (
        <p
          role="alert"
          className="rounded-md bg-danger px-3 py-2 text-sm font-medium text-danger-foreground"
        >
          {save.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          className="w-full sm:w-auto"
          disabled={
            checked.length === 0 ||
            missingNote ||
            missingReturn ||
            !reason ||
            save.isPending
          }
          onClick={() => reason && save.mutate(reason)}
        >
          <PackageCheck aria-hidden />
          {save.isPending ? 'Menyimpan…' : 'Terima barang'}
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {hint}
        </p>
      </div>
    </div>
  );
}
