import { useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

export type ChecklistItem = {
  sku: string;
  /** Untuk daftar jahit, karena SKU yang sama bisa ada di beberapa pesanan. */
  orderId?: string;
  name: string;
  quantity: number;
  note?: string;
  deadline?: string;
  /** Terlambat atau Hari ini. */
  urgent?: string | null;
};
type Checks = Map<string, string | null>;
type Change = { item: ChecklistItem; checked: boolean };

const lineKey = (sku: string, orderId?: string | null) =>
  `${orderId ?? ''}:${sku}`;
const itemKey = (item: ChecklistItem) => lineKey(item.sku, item.orderId);

function ItemText({ item, done }: { item: ChecklistItem; done: boolean }) {
  return (
    <>
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span
          className={cn(
            'block font-semibold',
            done && 'text-muted-foreground line-through',
          )}
        >
          {item.name}
        </span>
        <span className="block text-sm text-muted-foreground">
          SKU {item.sku}
        </span>
        {item.deadline && (
          <span className="block text-sm">
            {item.urgent && (
              <span className="mr-2 rounded-md bg-danger px-2 py-0.5 text-xs font-semibold text-danger-foreground">
                {item.urgent}
              </span>
            )}
            {item.deadline}
          </span>
        )}
        {item.note && (
          <span className="block text-xs text-muted-foreground">
            {item.note}
          </span>
        )}
      </span>
      <span className="shrink-0 text-2xl font-bold tabular-nums">
        {stockNumber.format(item.quantity)}
        <span className="ml-1 text-sm font-normal text-muted-foreground">
          pcs
        </span>
      </span>
    </>
  );
}

/** Tanpa `sheet`, daftar hanya ditampilkan karena belum menjadi cetakan. */
export function Checklist({
  items,
  verb,
  sheet,
}: {
  items: ChecklistItem[];
  verb: string;
  sheet?: { id: number; active: boolean };
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const queryKey = ['print-sheet-checks', sheet?.id];
  const checks = useQuery({
    queryKey,
    enabled: sheet !== undefined,
    async queryFn({ signal }): Promise<Checks> {
      const { data, error } = await getSupabaseClient()
        .rpc('get_print_sheet_checks', { p_sheet_id: sheet?.id ?? 0 })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the checks.');
      return new Map(
        data.map((row) => [
          lineKey(row.sku, row.order_id),
          row.checked_by_name,
        ]),
      );
    },
    refetchInterval: 15_000,
  });
  const toggle = useMutation({
    mutationKey: queryKey,
    async mutationFn({ item, checked }: Change) {
      const { error } = await getSupabaseClient().rpc('set_print_sheet_check', {
        p_sheet_id: sheet?.id ?? 0,
        p_sku: item.sku,
        p_checked: checked,
        ...(item.orderId && { p_order_id: item.orderId }),
      });
      if (error) throw new Error(error.message);
    },
    // Centang langsung terlihat, lalu dikembalikan jika gagal disimpan.
    async onMutate({ item, checked }) {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Checks>(queryKey, (current) => {
        const next = new Map(current);
        if (checked) next.set(itemKey(item), null);
        else next.delete(itemKey(item));
        return next;
      });
    },
    onError(error, { item, checked }) {
      queryClient.setQueryData<Checks>(queryKey, (current) => {
        const next = new Map(current);
        if (checked) next.delete(itemKey(item));
        else next.set(itemKey(item), null);
        return next;
      });
      toast.error(
        error.message.includes('Active print sheet')
          ? 'Cetakan ini sudah dibatalkan. Muat ulang halaman.'
          : 'Centang gagal disimpan. Periksa koneksi Anda, lalu coba lagi.',
      );
    },
    onSettled() {
      // Tunggu centang terakhir agar jawaban lama tidak menimpanya.
      if (queryClient.isMutating({ mutationKey: queryKey }) === 1)
        void queryClient.invalidateQueries({ queryKey });
    },
  });
  const done = items.filter((item) => checks.data?.has(itemKey(item))).length;
  const rowClass = 'flex min-h-16 items-center gap-4 px-4 py-3';

  if (!sheet)
    return (
      <ul className="divide-y rounded-2xl border bg-card">
        {items.map((item) => (
          <li key={itemKey(item)} className={rowClass}>
            <ItemText item={item} done={false} />
          </li>
        ))}
      </ul>
    );

  return (
    <div className="space-y-3">
      {checks.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat centang…
        </p>
      )}
      {checks.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-4">
          <p className="text-sm text-danger-foreground">
            Centang gagal dimuat. PDF tetap bisa dibuka.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void checks.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {checks.data && (
        <div className="space-y-1.5">
          <p role="status" className="text-sm font-semibold">
            {done === items.length
              ? `Semua ${stockNumber.format(items.length)} barang sudah ${verb}`
              : `${stockNumber.format(done)} dari ${stockNumber.format(items.length)} barang sudah ${verb}`}
          </p>
          <div
            aria-hidden
            className="h-2 overflow-hidden rounded-full bg-secondary"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
              style={{ width: `${(done / Math.max(items.length, 1)) * 100}%` }}
            />
          </div>
        </div>
      )}
      <ul className="divide-y rounded-2xl border bg-card">
        {items.map((item, index) => {
          const checked = checks.data?.has(itemKey(item)) ?? false;
          const inputId = `${id}-${index}`;
          return (
            <li key={itemKey(item)}>
              <label
                htmlFor={inputId}
                className={cn(
                  rowClass,
                  'cursor-pointer transition-colors duration-150 has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none',
                  checked && 'bg-accent',
                )}
              >
                <input
                  id={inputId}
                  type="checkbox"
                  className="size-7 shrink-0 cursor-pointer accent-primary"
                  checked={checked}
                  disabled={!sheet.active || !checks.data}
                  onChange={(event) =>
                    toggle.mutate({ item, checked: event.target.checked })
                  }
                />
                <ItemText item={item} done={checked} />
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
