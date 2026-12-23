import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { DueBadge } from '@/features/orders/OrderParts';
import { SellerItems } from '@/features/packing/SellerItems';
import {
  platformName,
  sellerItemsSchema,
} from '@/features/packing/packing-format';
import { stockDate } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';

const pageSize = 50;

export function useSellerGoods(page: number) {
  return useQuery({
    queryKey: ['seller-goods', page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_seller_goods', { p_offset: page * pageSize })
        .abortSignal(signal);
      if (error) throw new Error('Could not read seller goods.');
      return data.map((order) => ({
        ...order,
        items: sellerItemsSchema.parse(order.items),
      }));
    },
    refetchInterval: 30_000,
  });
}

/** Pesanan yang menunggu barang milik seller tiba di gudang. */
export function SellerGoods() {
  const [page, setPage] = useState(0);
  const goods = useSellerGoods(page);
  const rows = goods.data?.slice(0, pageSize) ?? [];
  const hasNext = (goods.data?.length ?? 0) > pageSize;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Pesanan ini berisi produk gudang dan produk Anda sendiri. Kirim produk
        Anda ke gudang agar bisa dikemas dalam satu paket, dan tulis nomor
        pesanannya di bungkusnya.
      </p>
      {goods.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat daftar…
        </p>
      )}
      {goods.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Daftar gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void goods.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {goods.isSuccess && rows.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          Tidak ada barang yang perlu dikirim ke gudang.
        </p>
      )}
      <ul className="space-y-3">
        {rows.map((order) => (
          <li
            key={order.id}
            className="space-y-3 rounded-2xl border bg-card p-4"
          >
            <div className="space-y-1 wrap-anywhere">
              <p className="font-semibold">Pesanan {order.external_order_id}</p>
              <p className="text-sm text-muted-foreground">
                {platformName(order.platform)} · {order.store_name}
                {order.ship_by &&
                  !order.due_status &&
                  ` · Batas kirim ${stockDate.format(new Date(order.ship_by))}`}
              </p>
              <DueBadge status={order.due_status} shipBy={order.ship_by} />
            </div>
            <SellerItems items={order.items} />
            {order.items.some((item) => !item.registered) && (
              <p className="text-sm text-muted-foreground">
                Kalau produk dengan tanda SKU belum terdaftar sebenarnya produk
                gudang, samakan SKU-nya dengan SKU dari gudang.
              </p>
            )}
          </li>
        ))}
      </ul>
      {(page > 0 || hasNext) && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Sebelumnya
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!hasNext}
            onClick={() => setPage(page + 1)}
          >
            Berikutnya
          </Button>
        </div>
      )}
    </div>
  );
}
