import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProductPhoto } from '@/features/products/ProductPhoto';
import { getSupabaseClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { StockSheet, type StockItem } from './StockSheet';
import { stockDate, stockNumber } from './stock-format';

const pageSize = 50;

export function StockPage() {
  // Dasbor membuka halaman ini dengan SKU yang kurang.
  const [params] = useSearchParams();
  const [input, setInput] = useState(params.get('q') ?? '');
  const [search, setSearch] = useState(input.trim());
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<StockItem>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const levels = useQuery({
    queryKey: ['stock-levels', search, page],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_stock_levels', {
          p_offset: page * pageSize,
          ...(search ? { p_search: search } : {}),
        })
        .abortSignal(signal);
      if (error) throw new Error('Could not read stock levels.');
      return data;
    },
  });
  const rows = levels.data?.slice(0, pageSize) ?? [];
  const hasNext = (levels.data?.length ?? 0) > pageSize;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Stok Gudang</h1>
        <p className="text-sm text-muted-foreground">
          Di rak adalah barang fisik. Dipesan adalah pesanan sudah dibayar yang
          belum dipacking. Tersedia adalah angka yang masih bisa dijual seller.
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
          <Label htmlFor="stock-search">Cari SKU atau nama produk</Label>
          <Input
            id="stock-search"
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
      {levels.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat stok…
        </p>
      )}
      {levels.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Stok gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void levels.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {levels.isSuccess && rows.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {search
            ? 'Tidak ada SKU yang cocok.'
            : 'Belum ada SKU gudang. Owner dapat mengaktifkan "Diproses gudang" pada Produk Master.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.map((item) => (
            <li
              key={item.sku}
              className="flex flex-wrap items-center gap-3 p-4"
            >
              <ProductPhoto key={item.image_url} url={item.image_url} />
              <div className="min-w-36 flex-1 space-y-1 wrap-anywhere">
                <p className="font-semibold">{item.display_name}</p>
                <p className="text-sm text-muted-foreground">SKU {item.sku}</p>
                {item.updated_at && (
                  <p className="text-xs text-muted-foreground">
                    Diperbarui {stockDate.format(new Date(item.updated_at))}
                  </p>
                )}
              </div>
              <dl className="grid grid-cols-3 gap-4 text-right">
                <div>
                  <dt className="text-xs text-muted-foreground">Di rak</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {item.updated_at ? (
                      stockNumber.format(item.on_hand)
                    ) : (
                      <span className="text-sm font-normal text-muted-foreground">
                        Belum dicatat
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Dipesan</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {stockNumber.format(item.reserved)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Tersedia</dt>
                  <dd
                    className={cn(
                      'text-2xl font-semibold tabular-nums',
                      item.available <= 0 && 'text-danger-foreground',
                    )}
                  >
                    {stockNumber.format(item.available)}
                  </dd>
                </div>
              </dl>
              <Button
                type="button"
                variant="outline"
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setSelected(item);
                }}
              >
                Catat & riwayat
              </Button>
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
      <StockSheet
        item={selected}
        onClose={() => setSelected(undefined)}
        returnFocus={() => opener.current?.focus()}
      />
    </div>
  );
}
