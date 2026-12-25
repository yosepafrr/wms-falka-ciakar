import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PackageOpen, Pencil, Truck } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { productionStageLabel } from '@/features/production/stages';
import { readableSku } from '@/features/products/MasterProductPicker';
import { SellerItems } from '@/features/packing/SellerItems';
import { PriorityNotes } from '@/features/packing/PriorityNotes';
import { priorityNotesSchema } from '@/features/packing/priority';
import { sellerItemsSchema } from '@/features/packing/packing-format';
import { ReturnList } from '@/features/returns/ReturnList';
import { readReturns } from '@/features/returns/returns';
import { getSupabaseClient } from '@/lib/supabase/client';
import { ArrangeShipmentSheet } from './ArrangeShipmentSheet';
import { BundleContentsForm } from './BundleContentsForm';
import { CorrectionForm } from './CorrectionForm';
import {
  CancelRequestBadge,
  DueBadge,
  GroupBadge,
  OrderItemInfo,
} from './OrderParts';
import { ManualOrderActions } from './ManualOrderActions';
import { PackageLabels } from './PackageLabels';
import {
  canArrangeShipment,
  estimatedShopeeCancelDate,
  itemsSchema,
  type PackageTarget,
  orderDate,
  orderDay,
  orderNumber,
  packagesSchema,
  platformLabels,
} from './order-format';

const linesSchema = z.array(
  z.object({
    sku: z.string(),
    product: z.string(),
    quantity: z.number().int(),
    short: z.number().int(),
    stage: z.string(),
  }),
);
const correctionsSchema = z.array(
  z.object({
    id: z.number(),
    originalSku: z.string().nullable(),
    originalQuantity: z.number(),
    sku: z.string().nullable(),
    quantity: z.number().nullable(),
    components: z
      .array(z.object({ sku: z.string(), quantity: z.number() }))
      .nullish(),
    reason: z.string(),
    correctedBy: z.string().nullable(),
    correctedAt: z.string(),
  }),
);

function useOrderDetail(orderId: string) {
  return useQuery({
    queryKey: ['order-detail', orderId],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_order_detail', { p_order_id: orderId })
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error('Could not read the order detail.');
      return (
        data && {
          ...data,
          items: itemsSchema.parse(data.items),
          packages: packagesSchema.parse(data.packages),
          lines: linesSchema.parse(data.lines),
          sellerItems: sellerItemsSchema.parse(data.seller_items),
          corrections: correctionsSchema.parse(data.corrections),
        }
      );
    },
    refetchInterval: 30_000,
  });
}

function PriorityHistory({ orderId }: { orderId: string }) {
  const history = useQuery({
    queryKey: ['order-detail', orderId, 'priorities'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_order_priorities', { p_order_id: orderId })
        .abortSignal(signal);
      if (error) throw new Error('Could not read the priority history.');
      return priorityNotesSchema.parse(data ?? []);
    },
  });
  if (history.isError)
    return (
      <Section title="Riwayat prioritas stok">
        <p role="alert" className="text-sm text-danger-foreground">
          Riwayat gagal dimuat.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void history.refetch()}
        >
          Coba lagi
        </Button>
      </Section>
    );
  if (!history.data?.length) return null;
  return (
    <Section title="Riwayat prioritas stok">
      <PriorityNotes notes={history.data} />
    </Section>
  );
}

function OrderReturns({ orderId }: { orderId: string }) {
  const returns = useQuery({
    queryKey: ['order-detail', orderId, 'returns'],
    queryFn: ({ signal }) => readReturns({ orderId }, signal),
  });
  if (returns.isError)
    return (
      <Section title="Barang retur">
        <p role="alert" className="text-sm text-danger-foreground">
          Data retur gagal dimuat.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void returns.refetch()}
        >
          Coba lagi
        </Button>
      </Section>
    );
  if (!returns.data?.length) return null;
  return (
    <Section title="Barang retur">
      <ReturnList entries={returns.data} />
    </Section>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 border-t pt-5">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function OrderDetailContent({ orderId }: { orderId: string }) {
  const detail = useOrderDetail(orderId);
  const [editing, setEditing] = useState<{
    lineKey: string;
    form: 'product' | 'contents';
  }>();
  const [arranging, setArranging] = useState<PackageTarget[] | null>(null);
  const order = detail.data;
  const manual = order?.platform === 'manual';

  if (!order)
    return (
      <>
        <SheetTitle className="pr-12 text-lg">Detail pesanan</SheetTitle>
        {detail.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            Memuat pesanan…
          </p>
        )}
        {detail.isError && (
          <div role="alert" className="space-y-3">
            <p className="text-sm text-danger-foreground">
              Pesanan gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void detail.refetch()}
            >
              Coba lagi
            </Button>
          </div>
        )}
        {detail.isSuccess && (
          <p className="text-sm text-muted-foreground">
            Pesanan tidak ditemukan.
          </p>
        )}
      </>
    );

  const estimatedCancelDate = estimatedShopeeCancelDate(order);

  return (
    <>
      <div className="space-y-2 pr-12 wrap-anywhere">
        <SheetTitle className="text-lg">
          Pesanan {order.external_order_id}
        </SheetTitle>
        <p className="text-sm text-muted-foreground">
          {platformLabels[order.platform] ?? order.platform} ·{' '}
          {order.store_name} · {orderDate.format(new Date(order.ordered_at))}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <GroupBadge group={order.status_group} />
          <CancelRequestBadge requested={order.cancel_requested} />
          {!manual && (
            <span className="text-xs text-muted-foreground">
              Status marketplace: {order.source_status}
            </span>
          )}
        </div>
        <DueBadge status={order.due_status} shipBy={order.ship_by} />
        {manual && order.ship_by && !order.due_status && (
          <p className="text-sm text-muted-foreground">
            Batas kirim {orderDate.format(new Date(order.ship_by))}
          </p>
        )}
        {order.cancel_by && (
          <p className="text-sm text-danger-foreground">
            Batal otomatis {orderDate.format(new Date(order.cancel_by))} jika
            belum dikirim
          </p>
        )}
        {estimatedCancelDate && (
          <p className="text-sm text-danger-foreground">
            Perkiraan batal otomatis <span className='font-bold'> {orderDay.format(estimatedCancelDate)} </span> jika
            belum dikirim
          </p>
        )}
        {order.packed_at && (
          <p className="text-sm text-muted-foreground">
            Dipacking {orderDate.format(new Date(order.packed_at))}
          </p>
        )}
      </div>

      {order.buyer_message && (
        <Section title={manual ? 'Catatan' : 'Catatan pembeli'}>
          <p className="rounded-xl bg-warning p-3 text-sm whitespace-pre-wrap text-warning-foreground wrap-anywhere">
            {order.buyer_message}
          </p>
        </Section>
      )}

      <Section title="Produk dipesan">
        {order.items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Rincian produk belum tersedia.
          </p>
        )}
        <ul className="space-y-4">
          {order.items.map((item, index) => {
            const { lineKey } = item;
            const form = editing?.lineKey === lineKey && editing?.form;
            return (
              <li key={lineKey ?? index} className="space-y-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <OrderItemInfo item={item} />
                  </div>
                  {order.can_correct && lineKey && !form && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Koreksi ${item.product}`}
                      onClick={() => setEditing({ lineKey, form: 'product' })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  )}
                </div>
                {order.can_correct && lineKey && !form && item.components && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditing({ lineKey, form: 'contents' })}
                  >
                    <PackageOpen aria-hidden />
                    Ubah isi paket
                  </Button>
                )}
                {order.can_correct && lineKey && form === 'contents' && (
                  <BundleContentsForm
                    orderId={orderId}
                    item={item}
                    lineKey={lineKey}
                    onClose={() => setEditing(undefined)}
                  />
                )}
                {order.can_correct && lineKey && form === 'product' && (
                  <CorrectionForm
                    orderId={orderId}
                    item={item}
                    lineKey={lineKey}
                    onClose={() => setEditing(undefined)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      {order.lines.length > 0 && (
        <Section title="Ketersediaan barang gudang">
          <ul className="divide-y rounded-xl border">
            {order.lines.map((line) => (
              <li
                key={line.sku}
                className="flex items-start justify-between gap-3 p-3 text-sm"
              >
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">
                    {line.product}{' '}
                    <span className="tabular-nums">
                      ×{orderNumber.format(line.quantity)}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    SKU {line.sku}
                  </p>
                </div>
                {line.short === 0 ? (
                  <span className="shrink-0 rounded-md bg-success px-2 py-0.5 text-xs font-semibold text-success-foreground">
                    Siap di rak
                  </span>
                ) : (
                  <span className="shrink-0 rounded-md bg-danger px-2 py-0.5 text-right text-xs font-semibold text-danger-foreground">
                    Kurang {orderNumber.format(line.short)} ·{' '}
                    {productionStageLabel(line.stage)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {order.sellerItems.length > 0 && !order.packed_at && (
        <Section title="Barang dari seller">
          <p className="text-sm text-muted-foreground">
            Digabung di gudang sebelum dikirim. Penerimaannya ditandai di
            Antrian Packing.
          </p>
          <SellerItems items={order.sellerItems} />
        </Section>
      )}

      {manual && (
        <ManualOrderActions
          orderId={orderId}
          open={order.source_status === 'READY'}
          packed={Boolean(order.packed_at)}
        />
      )}

      {!manual && (
        <Section title="Pengiriman">
          <p className="text-sm">
            {[order.shipping_service, order.shipping_carrier]
              .filter(Boolean)
              .join(' · ') || 'Layanan pengiriman belum tersedia.'}
          </p>
          {order.ship_by && !order.due_status && (
            <p className="text-sm text-muted-foreground">
              Batas kirim {orderDate.format(new Date(order.ship_by))}
            </p>
          )}
          <PackageLabels
            orderId={orderId}
            packages={order.packages}
            canPrint={order.can_print}
          />
          {canArrangeShipment(order.source_status) &&
            (order.packages.length > 0 ? (
              <Button
                type="button"
                onClick={() =>
                  setArranging(
                    order.packages.map((item) => ({
                      orderId,
                      externalOrderId: order.external_order_id,
                      platform: order.platform,
                      storeName: order.store_name,
                      item,
                    })),
                  )
                }
              >
                <Truck aria-hidden />
                Atur pengiriman
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                Paket belum tersedia. Sinkronkan pesanan sebelum mengatur
                pengiriman.
              </p>
            ))}
          <ArrangeShipmentSheet
            targets={arranging}
            onClose={() => setArranging(null)}
          />
        </Section>
      )}

      <OrderReturns orderId={orderId} />

      <PriorityHistory orderId={orderId} />

      {order.corrections.length > 0 && (
        <Section title="Riwayat koreksi">
          <ol className="divide-y rounded-xl border">
            {order.corrections.map((entry) => (
              <li
                key={entry.id}
                className="space-y-1 p-3 text-sm wrap-anywhere"
              >
                <p>
                  {entry.originalSku ?? 'Tanpa SKU'} ×
                  {orderNumber.format(entry.originalQuantity)} →{' '}
                  <strong>
                    {entry.sku === null
                      ? 'dikembalikan ke data asli'
                      : entry.components &&
                          entry.sku === entry.originalSku?.trim() &&
                          entry.quantity === entry.originalQuantity
                        ? 'isi paket diubah'
                        : `${entry.sku} ×${orderNumber.format(entry.quantity ?? 0)}`}
                  </strong>
                </p>
                {entry.components && (
                  <p>
                    Isi paket:{' '}
                    {entry.components
                      .map(
                        (component) =>
                          `${readableSku(component.sku)} ×${orderNumber.format(component.quantity)}`,
                      )
                      .join(' · ')}
                  </p>
                )}
                <p className="text-muted-foreground">{entry.reason}</p>
                <p className="text-xs text-muted-foreground">
                  {orderDate.format(new Date(entry.correctedAt))} ·{' '}
                  {entry.correctedBy ?? 'Pengguna WMS'}
                </p>
              </li>
            ))}
          </ol>
        </Section>
      )}
      {!manual && (
        <p className="text-xs text-muted-foreground">
          Disinkronkan {orderDate.format(new Date(order.synced_at))}
        </p>
      )}
    </>
  );
}

export function OrderDetailSheet({
  orderId,
  onClose,
}: {
  orderId: string | null;
  onClose: () => void;
}) {
  // Pertahankan isi panel selama animasi tutup berjalan.
  const [shown, setShown] = useState(orderId);
  if (orderId && orderId !== shown) setShown(orderId);
  return (
    <Sheet open={Boolean(orderId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full gap-0 overflow-y-auto sm:max-w-xl"
      >
        <div className="space-y-5 p-5 pt-6">
          {shown && <OrderDetailContent key={shown} orderId={shown} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
