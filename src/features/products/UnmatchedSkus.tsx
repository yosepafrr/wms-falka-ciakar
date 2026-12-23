import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { getSupabaseClient } from '@/lib/supabase/client';
import { useCatalogChange } from '@/features/seller/seller-catalog';
import { catalogNumber, useCatalogStores } from './catalog';
import { ProductPhoto } from './ProductPhoto';

type Reason = 'empty' | 'similar' | 'unknown' | 'own';
const pageSize = 20;
const previewSize = 5;
const reasonOptions = [
  { value: 'all', label: 'Semua masalah' },
  { value: 'empty', label: 'SKU kosong' },
  { value: 'similar', label: 'Beda penulisan' },
  { value: 'unknown', label: 'Tidak ada di Produk Master' },
  { value: 'own', label: 'Ditandai milik seller' },
] as const;
const variantsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string().nullable(),
    sku: z.string().nullable(),
    reason: z.enum(['empty', 'similar', 'unknown', 'own']),
    suggestedSku: z.string().nullable(),
  }),
);
type UnmatchedVariant = z.infer<typeof variantsSchema>[number];

function platformName(platform: 'shopee' | 'tiktok') {
  return platform === 'shopee' ? 'Shopee' : 'TikTok Shop';
}

function problem(variant: UnmatchedVariant) {
  if (variant.reason === 'empty') return 'SKU belum diisi';
  if (variant.reason === 'similar')
    return `Ganti menjadi ${variant.suggestedSku}`;
  if (variant.reason === 'own') return 'Milik seller';
  return 'Tidak ada di Produk Master';
}

async function readUnmatched(
  storeId: string,
  reason: Reason | 'all',
  page: number,
  signal: AbortSignal,
) {
  const db = getSupabaseClient();
  const { data, error } = await db
    .rpc('list_unmatched_skus', {
      p_store_id: storeId === 'all' ? undefined : storeId,
      p_reason: reason === 'all' ? undefined : reason,
      p_offset: page * pageSize,
    })
    .abortSignal(signal);
  if (error) throw error;
  const products = data.map((product) => ({
    ...product,
    variants: variantsSchema.parse(product.variants),
  }));
  if (products.length > 0) return { products, hasCatalog: true };

  // Katalog yang belum disinkronkan tidak boleh terlihat seperti sudah cocok.
  let catalog = db
    .from('marketplace_catalog_products')
    .select('id')
    .limit(1)
    .abortSignal(signal);
  if (storeId !== 'all') catalog = catalog.eq('store_id', storeId);
  const existing = await catalog;
  if (existing.error) throw existing.error;
  return { products, hasCatalog: existing.data.length > 0 };
}
type UnmatchedProduct = Awaited<
  ReturnType<typeof readUnmatched>
>['products'][number];

function UnmatchedRow({ product }: { product: UnmatchedProduct }) {
  const change = useCatalogChange();
  const [expanded, setExpanded] = useState(false);
  const variants = expanded
    ? product.variants
    : product.variants.slice(0, previewSize);
  return (
    <li className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <ProductPhoto key={product.image_url} url={product.image_url} />
        <div className="min-w-0 wrap-anywhere">
          <p className="font-semibold">{product.product_name}</p>
          <p className="text-sm text-muted-foreground">
            {platformName(product.platform)} · {product.store_name}
            {product.source_status ? ` · ${product.source_status}` : ''}
          </p>
        </div>
      </div>
      <ul className="divide-y rounded-xl border bg-muted">
        {variants.map((variant) => (
          <li
            key={variant.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3 text-sm wrap-anywhere"
          >
            <div className="min-w-40 flex-1">
              <p className="font-medium">{variant.name ?? 'Varian standar'}</p>
              {variant.sku && (
                <p className="text-muted-foreground">SKU {variant.sku}</p>
              )}
            </div>
            <p
              className={
                variant.reason === 'own'
                  ? 'rounded-md bg-accent px-2 py-0.5 font-medium text-accent-foreground'
                  : variant.reason === 'similar'
                    ? 'rounded-md bg-warning px-2 py-0.5 font-medium text-warning-foreground'
                    : 'rounded-md bg-danger px-2 py-0.5 font-medium text-danger-foreground'
              }
            >
              {problem(variant)}
            </p>
            {variant.reason === 'own' && variant.sku && product.store_id && (
              <Button
                type="button"
                variant="outline"
                disabled={change.isPending}
                aria-label={`Hapus tanda milik seller: ${variant.sku}`}
                onClick={() =>
                  change.mutate(
                    {
                      kind: 'mark',
                      storeId: product.store_id,
                      skus: [variant.sku!],
                      own: false,
                    },
                    { onError: (error) => toast.error(error.message) },
                  )
                }
              >
                Hapus tanda
              </Button>
            )}
          </li>
        ))}
      </ul>
      {product.variants.length > previewSize && (
        <Button
          type="button"
          variant="outline"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? 'Tampilkan lebih sedikit'
            : `Tampilkan semua ${catalogNumber.format(product.variants.length)} varian`}
        </Button>
      )}
    </li>
  );
}

/** Varian di toko seller yang pesanannya tidak akan dikenali gudang. */
export function UnmatchedSkus() {
  const [storeId, setStoreId] = useState('all');
  const [reason, setReason] = useState<Reason | 'all'>('all');
  const [page, setPage] = useState(0);
  const stores = useCatalogStores();
  const unmatched = useQuery({
    queryKey: ['unmatched-skus', storeId, reason, page],
    queryFn: ({ signal }) => readUnmatched(storeId, reason, page, signal),
    // Produk Master atau katalog bisa baru saja diubah di tab lain.
    staleTime: 0,
  });
  const products = unmatched.data?.products.slice(0, pageSize) ?? [];
  const hasNext = (unmatched.data?.products.length ?? 0) > pageSize;

  async function copy() {
    const text = products
      .map((product) =>
        [
          `${product.product_name} (${platformName(product.platform)} · ${product.store_name})`,
          ...product.variants.map(
            (variant) =>
              `- ${variant.name ?? 'Varian standar'}${variant.sku ? `, SKU ${variant.sku}` : ''}: ${problem(variant)}`,
          ),
        ].join('\n'),
      )
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success(
        page > 0 || hasNext
          ? 'Daftar di halaman ini disalin.'
          : 'Daftar disalin.',
      );
    } catch {
      toast.error(
        'Daftar gagal disalin. Izinkan akses papan klip, lalu ulangi.',
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="unmatched-store">Toko marketplace</Label>
          <Select
            id="unmatched-store"
            className="w-full sm:w-72"
            value={storeId}
            onValueChange={(value) => {
              setStoreId(value);
              setPage(0);
            }}
            options={[
              { value: 'all', label: 'Semua toko' },
              ...(stores.data ?? []).map((store) => ({
                value: store.id,
                label: `${platformName(store.platform)} · ${store.display_name}`,
              })),
            ]}
          />
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="unmatched-reason">Masalah</Label>
          <Select<Reason | 'all'>
            id="unmatched-reason"
            className="w-full sm:w-64"
            value={reason}
            onValueChange={(value) => {
              setReason(value);
              setPage(0);
            }}
            options={reasonOptions}
          />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Daftar ini memakai katalog yang terakhir disinkronkan. Setelah seller
        memperbaiki SKU, sinkronkan tokonya di Produk Marketplace.
      </p>
      {stores.isError && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void stores.refetch()}
        >
          Daftar toko gagal dimuat. Coba lagi
        </Button>
      )}
      {unmatched.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memeriksa SKU…
        </p>
      )}
      {unmatched.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            SKU gagal diperiksa. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void unmatched.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {unmatched.isSuccess && products.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {!unmatched.data.hasCatalog
            ? 'Katalog toko belum disinkronkan, jadi SKU belum bisa diperiksa. Sinkronkan dulu di Produk Marketplace.'
            : reason === 'all'
              ? 'Semua SKU di katalog cocok dengan Produk Master.'
              : 'Tidak ada varian dengan masalah ini.'}
        </p>
      )}
      {products.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="font-semibold">
              {catalogNumber.format(products[0].total_variants)} varian{' '}
              {reason === 'own' ? 'milik seller' : 'perlu diperbaiki'}
            </p>
            {/* Daftar gabungan bisa membocorkan data toko milik seller lain. */}
            {reason === 'own' ? null : storeId === 'all' ? (
              <p className="text-sm text-muted-foreground">
                Pilih satu toko untuk menyalin daftarnya.
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => void copy()}
              >
                <Copy aria-hidden />
                Salin untuk seller
              </Button>
            )}
          </div>
          <ul className="divide-y rounded-2xl border bg-card">
            {products.map((product) => (
              <UnmatchedRow key={product.product_id} product={product} />
            ))}
          </ul>
        </>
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
