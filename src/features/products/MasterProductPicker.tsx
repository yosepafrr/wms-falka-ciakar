import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getSupabaseClient } from '@/lib/supabase/client';

export type PickedProduct = {
  sku: string;
  display_name: string;
  /**
   * Hanya untuk pencarian per pesanan. `marked` = ditandai seller tetapi belum ada di Produk Master,
   * `typed` = nama barang seller yang diketik.
   */
  kind?: string;
};

/** Kode toko di belakang SKU barang seller tidak berguna bagi pembaca. */
export function readableSku(sku: string) {
  return sku.replace(/@[0-9a-f]{6}$/, '');
}

/**
 * Pencarian produk berdasarkan SKU atau nama. `master` hanya untuk Owner dan Super Admin.
 * `warehouse` juga untuk seller dan hanya berisi barang satuan yang diproses gudang.
 * `manual` untuk peran gudang dan berisi barang satuan serta paket yang diproses gudang.
 * Dengan `orderId`, pencarian memuat barang gudang dan barang seller dari toko pesanan itu.
 */
export function MasterProductPicker({
  label,
  exclude = [],
  autoFocus = false,
  source = 'master',
  orderId,
  withBundles = false,
  onPick,
}: {
  label: string;
  exclude?: string[];
  autoFocus?: boolean;
  source?: 'master' | 'warehouse' | 'manual';
  orderId?: string;
  /** Untuk mengganti SKU: hanya produk yang sudah terdaftar, termasuk paket. */
  withBundles?: boolean;
  onPick: (product: PickedProduct) => void;
}) {
  const id = useId();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(input.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [input]);
  const products = useQuery({
    queryKey: [
      'master-products',
      'picker',
      orderId ?? source,
      withBundles,
      search,
    ],
    enabled: search.length > 0,
    async queryFn({ signal }): Promise<PickedProduct[]> {
      if (orderId) {
        const found = await getSupabaseClient()
          .rpc('find_order_products', {
            p_order_id: orderId,
            p_search: search,
            p_with_bundles: withBundles,
          })
          .abortSignal(signal);
        if (found.error) throw new Error('Could not search products.');
        return found.data;
      }
      if (source === 'manual') {
        const found = await getSupabaseClient()
          .rpc('find_manual_order_products', { p_search: search })
          .abortSignal(signal);
        if (found.error) throw new Error('Could not search products.');
        return found.data;
      }
      if (source === 'warehouse') {
        const found = await getSupabaseClient()
          .rpc('find_warehouse_products', { p_search: search })
          .abortSignal(signal);
        if (found.error) throw new Error('Could not search products.');
        return found.data;
      }
      // Tanda kutip dan garis miring dilepas agar aman di dalam filter or().
      const pattern = `"%${search.replace(/["\\]/g, '').replace(/[%_]/g, '\\\\$&')}%"`;
      const { data, error } = await getSupabaseClient()
        .from('master_products')
        .select('sku, display_name')
        .or(`sku.ilike.${pattern},display_name.ilike.${pattern}`)
        .order('sku')
        .limit(20)
        .abortSignal(signal);
      if (error) throw new Error('Could not search master products.');
      return data;
    },
  });
  const rows =
    products.data?.filter((product) => !exclude.includes(product.sku)) ?? [];

  function pick(product: PickedProduct) {
    onPick(product);
    setInput('');
    setSearch('');
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        autoFocus={autoFocus}
        type="search"
        autoComplete="off"
        placeholder="Ketik SKU atau nama produk…"
        value={input}
        maxLength={120}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          // Enter di kolom pencarian tidak mengirim formulir induknya.
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      {search && products.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Mencari produk…
        </p>
      )}
      {products.isError && (
        <p role="alert" className="text-sm text-danger-foreground">
          Produk gagal dicari. Periksa koneksi Anda, lalu coba lagi.
        </p>
      )}
      {search && products.isSuccess && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Tidak ada produk yang cocok.
        </p>
      )}
      {search && rows.length > 0 && (
        <ul className="max-h-56 divide-y overflow-y-auto rounded-xl border">
          {rows.map((product) => (
            <li key={product.sku}>
              <button
                type="button"
                className="min-h-11 w-full px-3 py-2 text-left text-sm transition-colors duration-150 outline-none wrap-anywhere hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none"
                onClick={() => pick(product)}
              >
                <span className="font-medium">{product.display_name}</span>{' '}
                <span className="text-muted-foreground">
                  · SKU {readableSku(product.sku)}
                </span>
                {(product.kind === 'seller' || product.kind === 'marked') && (
                  <span className="ml-2 rounded-md bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
                    Dari seller
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {orderId && !withBundles && search && products.isSuccess && (
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 max-w-full whitespace-normal text-left wrap-anywhere"
          onClick={() =>
            pick({
              sku: `typed:${search.toLowerCase()}`,
              display_name: search,
              kind: 'typed',
            })
          }
        >
          <Plus aria-hidden />
          Pakai “{search}” sebagai barang seller
        </Button>
      )}
    </div>
  );
}
