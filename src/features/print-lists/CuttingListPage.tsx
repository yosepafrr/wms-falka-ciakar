import { useQuery } from '@tanstack/react-query';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { CheckBox, Deadline, PrintSheet } from './PrintSheet';
import { cutRowsSchema } from './print-lists';
import { usePrintSheets } from './use-print-sheets';

/** Batch besar cukup menampilkan beberapa pesanan agar tabel tetap ringkas. */
const maxOrders = 6;

export function CuttingListPage() {
  const sheets = usePrintSheets('cutting');
  const list = useQuery({
    queryKey: ['production-board', 'cutting-list'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_cutting_list')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the cutting list.');
      return cutRowsSchema.parse(data);
    },
  });
  const rows =
    sheets.sheetId !== null
      ? cutRowsSchema.parse(sheets.sheet.data?.rows ?? [])
      : (list.data ?? []);
  const pieces = rows.reduce((sum, row) => sum + row.to_cut, 0);

  return (
    <PrintSheet
      title="Daftar potong"
      description="Kekurangan barang yang belum pernah dicetak, digabung per SKU. Setelah dicetak, jumlahnya ditandai dan tidak ikut di cetakan berikutnya."
      back={{ to: '/wms/production', label: 'Produksi' }}
      path="/wms/cutting-list"
      sheets={sheets}
      list={list}
      unit="SKU"
      onPrint={() => sheets.create.mutate([])}
      empty={
        rows.length > 0
          ? undefined
          : 'Tidak ada kebutuhan potong yang belum dicetak.'
      }
      summary={`${stockNumber.format(rows.length)} SKU · total ${stockNumber.format(pieces)} pcs`}
    >
      <table>
        <thead>
          <tr>
            <th scope="col" className="w-16">
              Selesai
            </th>
            <th scope="col">Barang</th>
            <th scope="col" className="w-20 text-right">
              Potong
            </th>
            <th scope="col" className="w-32">
              Batas kirim terdekat
            </th>
            <th scope="col" className="w-32">
              Hasil potong
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const hidden = row.orders.length - maxOrders;
            return (
              <tr key={row.sku}>
                <td>
                  <CheckBox />
                </td>
                <td>
                  <p className="print-name">{row.display_name}</p>
                  <p className="print-sub">SKU {row.sku}</p>
                  <p>
                    <small>
                      Untuk{' '}
                      {row.orders
                        .slice(0, maxOrders)
                        .map(
                          (order) =>
                            `${order.externalOrderId} (${order.storeName}) ×${stockNumber.format(order.quantity)}`,
                        )
                        .join(', ')}
                      {hidden > 0 &&
                        `, dan ${stockNumber.format(hidden)} pesanan lain`}
                    </small>
                  </p>
                </td>
                <td className="print-quantity">
                  {stockNumber.format(row.to_cut)}
                </td>
                <td>
                  <Deadline status={row.due_status} shipBy={row.ship_by} />
                </td>
                {/* Diisi tangan oleh tukang potong. */}
                <td>
                  <span className="print-write" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="print-message">
        Setelah selesai, catat hasilnya di WMS: Produksi, Antrian potong, Catat
        potong. Selama belum dicatat, barang tetap ada di Antrian potong.
      </p>
    </PrintSheet>
  );
}
