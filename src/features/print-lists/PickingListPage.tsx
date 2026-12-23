import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { platformName } from '@/features/packing/packing-format';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { CheckBox, Deadline, PrintSheet } from './PrintSheet';
import {
  keepPackagesTogether,
  pickRowsSchema,
  totalPicks,
} from './print-lists';
import { usePrintSheets } from './use-print-sheets';

export function PickingListPage() {
  const sheets = usePrintSheets('picking');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const list = useQuery({
    queryKey: ['packing-queue', 'picking-list'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_picking_list')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the picking list.');
      return pickRowsSchema.parse(data);
    },
  });
  const all = keepPackagesTogether(list.data ?? []);
  const urgentIds = new Set(
    all
      .filter((order) => order.due_status)
      .flatMap((order) => [order.id, ...order.combined.map(({ id }) => id)]),
  );
  const urgent = all.filter((order) => urgentIds.has(order.id));
  const unprinted = urgentOnly ? urgent : all;
  const saved = sheets.sheetId !== null;
  const orders = saved
    ? keepPackagesTogether(pickRowsSchema.parse(sheets.sheet.data?.rows ?? []))
    : unprinted;
  const totals = totalPicks(orders.map((order) => order.items));
  const pieces = totals.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <PrintSheet
      title="Daftar ambil barang"
      description="Pesanan siap dipacking yang belum pernah dicetak. Setelah dicetak, pesanan ditandai dan tidak ikut di cetakan berikutnya."
      back={{ to: '/wms/packing', label: 'Antrian Packing' }}
      path="/wms/picking-list"
      sheets={sheets}
      list={list}
      unit="pesanan"
      onPrint={() => sheets.create.mutate(unprinted.map(({ id }) => id))}
      empty={
        orders.length > 0
          ? undefined
          : urgentOnly && all.length > 0
            ? 'Tidak ada pesanan baru yang harus dikirim hari ini.'
            : 'Tidak ada pesanan siap yang belum dicetak.'
      }
      summary={`${stockNumber.format(orders.length)} pesanan${urgentOnly && !saved ? ' yang harus dikirim hari ini' : ''} · ${stockNumber.format(pieces)} pcs diambil dari rak`}
      controls={
        <div
          role="group"
          aria-label="Pesanan yang dicetak"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              [false, 'Semua yang siap', all.length],
              [true, 'Harus dikirim hari ini', urgent.length],
            ] as const
          ).map(([value, label, count]) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              aria-pressed={urgentOnly === value}
              className={cn(
                urgentOnly === value &&
                  'border-primary bg-accent text-accent-foreground ring-1 ring-primary',
              )}
              onClick={() => setUrgentOnly(value)}
            >
              {label}
              {list.isSuccess && ` (${stockNumber.format(count)})`}
            </Button>
          ))}
        </div>
      }
    >
      <h3>1. Ambil dari rak</h3>
      <table className="print-totals">
        <thead>
          <tr>
            <th scope="col" className="w-16">
              Ambil
            </th>
            <th scope="col">Barang</th>
            <th scope="col">SKU</th>
            <th scope="col" className="w-20 text-right">
              Jumlah
            </th>
          </tr>
        </thead>
        <tbody>
          {totals.map((item) => (
            <tr key={item.sku}>
              <td>
                <CheckBox />
              </td>
              <td className="print-name">{item.product}</td>
              <td className="print-sub">{item.sku}</td>
              <td className="print-quantity">
                {stockNumber.format(item.quantity)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>2. Bagikan per pesanan</h3>
      <table>
        <thead>
          <tr>
            <th scope="col" className="w-16">
              Selesai
            </th>
            <th scope="col" className="w-11">
              No
            </th>
            <th scope="col" className="w-[33%]">
              Pesanan
            </th>
            <th scope="col">Isi paket</th>
            <th scope="col" className="w-28">
              Batas kirim
            </th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order, index) => (
            <tr key={order.id}>
              <td>
                <CheckBox />
              </td>
              <td className="tabular-nums">{index + 1}</td>
              <td>
                <p className="print-name">{order.external_order_id}</p>
                {order.replaces_sheet !== null && (
                  <p className="print-note">
                    ISI BERUBAH, ganti cetakan no. {order.replaces_sheet}
                  </p>
                )}
                <p className="print-sub">
                  {platformName(order.platform)} · {order.store_name}
                </p>
                {order.tracking_numbers.length > 0 && (
                  <p className="print-sub">
                    Resi {order.tracking_numbers.join(', ')}
                  </p>
                )}
                {order.combined.length > 0 && (
                  <p className="print-note">
                    Satu paket dengan{' '}
                    {order.combined
                      .map((other) => other.externalOrderId)
                      .join(', ')}
                  </p>
                )}
                {order.buyer_message && (
                  <p className="print-message">
                    Catatan pembeli: {order.buyer_message}
                  </p>
                )}
              </td>
              <td>
                <ul className="print-items">
                  {order.items.map((item) => (
                    <li key={item.sku}>
                      <CheckBox />
                      <span>
                        {item.product}
                        <small>{item.sku}</small>
                      </span>
                      <b>×{item.quantity}</b>
                    </li>
                  ))}
                  {order.sellerItems.map((item) => (
                    <li key={item.key}>
                      <CheckBox />
                      <span>
                        {item.product ?? 'Produk tanpa nama'}
                        <small>Barang dari seller, tidak di rak</small>
                      </span>
                      <b>×{item.quantity}</b>
                    </li>
                  ))}
                </ul>
              </td>
              <td>
                <Deadline status={order.due_status} shipBy={order.ship_by} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PrintSheet>
  );
}
