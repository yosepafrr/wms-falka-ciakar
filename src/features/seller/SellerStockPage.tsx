import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

const pageSize = 50;

export function SellerStockPage() {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const stock = useQuery({
    queryKey: ['seller-stock', search, page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_seller_stock', {
          p_offset: page * pageSize,
          ...(search ? { p_search: search } : {}),
        })
        .abortSignal(signal);
      if (error) throw new Error('Could not read seller stock.');
      return data;
    },
    refetchInterval: 30_000,
  });
  const rows = stock.data?.slice(0, pageSize) ?? [];
  const hasNext = (stock.data?.length ?? 0) > pageSize;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Stok Tersedia
        </h1>
        <p className="text-sm text-muted-foreground">
          Jumlah yang masih bisa dijual dari gudang Falka Ciakar: stok di rak
          dan finishing, dikurangi pesanan semua toko yang sudah dibayar tapi
          belum dipacking. Diperbarui otomatis setiap 30 detik.
        </p>
      </div>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(input.trim());
          setPage(0);
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <div className="min-w-40 flex-1 space-y-2">
          <Label htmlFor="seller-stock-search">Cari SKU atau nama produk</Label>
          <Input
            id="seller-stock-search"
            type="search"
            value={input}
            maxLength={120}
            onChange={(event) => setInput(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden />
          Cari
        </Button>
      </form>
      {stock.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat stok…
        </p>
      )}
      {stock.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Stok gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void stock.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {stock.isSuccess && rows.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {search ? 'Tidak ada SKU yang cocok.' : 'Belum ada produk gudang.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.map((item) => (
            <li key={item.sku} className="flex items-center gap-3 p-4">
              <ProductPhoto key={item.image_url} url={item.image_url} />
              <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
                <p className="font-semibold">{item.display_name}</p>
                <p className="text-sm text-muted-foreground">SKU {item.sku}</p>
              </div>
              <p className="text-right">
                <span
                  className={cn(
                    'block text-2xl font-semibold tabular-nums',
                    item.available <= 0 && 'text-danger-foreground',
                  )}
                >
                  {item.available > 0
                    ? stockNumber.format(item.available)
                    : 'Habis'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {item.available > 0
                    ? 'pcs tersedia'
                    : item.available < 0
                      ? `Kurang ${stockNumber.format(-item.available)} pcs untuk pesanan`
                      : 'Jangan dijual dulu'}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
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
