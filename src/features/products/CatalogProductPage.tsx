import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';
import { catalogDate, parseCatalogVariants, useCatalogSync } from './catalog';
import { CatalogVariantRows } from './MarketplaceCatalog';
import { imageSchema } from './ProductPhoto';

function plainDescription(value: string | null) {
  if (!value?.includes('<')) return value;

  const template = document.createElement('template');
  template.innerHTML = value;
  template.content
    .querySelectorAll('script, style')
    .forEach((node) => node.remove());
  template.content
    .querySelectorAll('br, p, li, div')
    .forEach((node) => node.after('\n'));
  return template.content.textContent?.trim();
}

export function CatalogProductPage() {
  const productId = z.uuid().safeParse(useParams().productId).data;
  const [params] = useSearchParams();
  const product = useQuery({
    queryKey: ['catalog-detail', productId],
    enabled: Boolean(productId),
    async queryFn({ signal }) {
      if (!productId) throw new Error('Marketplace product ID is invalid.');
      const { data, error } = await getSupabaseClient()
        .from('marketplace_catalog_products')
        .select('*, marketplace_stores(display_name, platform)')
        .eq('id', productId)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data
        ? { ...data, variants: parseCatalogVariants(data.variants) }
        : null;
    },
  });
  const item = product.data;
  const { status, sync } = useCatalogSync(item?.store_id);
  const storeScope = params.get('store') === 'all' ? 'all' : item?.store_id;
  const returnUrl = storeScope ? `/products?store=${storeScope}` : '/products';

  return (
    <div className="space-y-5">
      <Button asChild variant="outline">
        <Link to={returnUrl}>
          <ArrowLeft aria-hidden /> Kelola Produk
        </Link>
      </Button>
      {productId && product.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat detail produk…
        </p>
      )}
      {product.isError && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void product.refetch()}
        >
          Detail gagal dimuat. Coba lagi
        </Button>
      )}
      {(!productId || product.data === null) && <p>Produk tidak ditemukan.</p>}
      {item && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1 wrap-anywhere">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {item.display_name}
              </h1>
              <p className="text-sm text-muted-foreground">
                {item.marketplace_stores?.platform === 'shopee'
                  ? 'Shopee'
                  : 'TikTok Shop'}{' '}
                · {item.marketplace_stores?.display_name}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={sync.isPending}
              onClick={() => sync.mutate([item.id])}
            >
              <RefreshCw aria-hidden /> Sinkronkan produk
            </Button>
          </div>
          {status.data && status.data.pending > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              Sinkronisasi katalog toko sedang berjalan.
            </p>
          )}
          {status.data && status.data.failed > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              Sebagian sinkronisasi toko gagal. Coba ulang jika data belum
              diperbarui.
            </p>
          )}
          <section
            aria-label="Informasi produk"
            className="space-y-4 rounded-xl border bg-card p-4 sm:p-5"
          >
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">ID produk marketplace</dt>
                <dd className="wrap-anywhere">{item.external_product_id}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Status marketplace</dt>
                <dd>{item.source_status ?? 'Tidak tersedia'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Kategori</dt>
                <dd>{item.category ?? 'Tidak tersedia'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Terakhir disinkronkan</dt>
                <dd>{catalogDate.format(new Date(item.synced_at))} WIB</dd>
              </div>
            </dl>
            {item.images.length > 0 && (
              <ul aria-label="Gambar produk" className="flex flex-wrap gap-2">
                {item.images
                  .filter((url) => imageSchema.safeParse(url).success)
                  .map((url, index) => (
                    <li key={`${url}:${index}`}>
                      <img
                        src={url}
                        alt={`Foto produk ${index + 1}`}
                        width={112}
                        height={112}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="size-28 rounded-lg border object-cover"
                      />
                    </li>
                  ))}
              </ul>
            )}
            <div className="space-y-1 text-sm">
              <h2 className="font-semibold">Deskripsi</h2>
              <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                {plainDescription(item.description) ||
                  'Deskripsi belum tersedia.'}
              </p>
            </div>
          </section>
          <section aria-labelledby="catalog-variants" className="space-y-3">
            <h2 id="catalog-variants" className="font-semibold">
              Varian dan SKU
            </h2>
            <CatalogVariantRows variants={item.variants} />
          </section>
        </>
      )}
    </div>
  );
}
