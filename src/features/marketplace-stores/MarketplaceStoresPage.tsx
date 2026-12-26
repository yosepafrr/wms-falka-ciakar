import { useMutation, useQuery } from '@tanstack/react-query';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { ExternalLink, Link2, RefreshCw, Store } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { StoreShipping } from './StoreShipping';
import { StoreOrderPull, useOrderPullStatus } from './order-pull';

type MarketplaceStore =
  Database['public']['Tables']['marketplace_stores']['Row'];
type Platform = MarketplaceStore['platform'];

const platforms = [
  { id: 'shopee', label: 'Shopee' },
  { id: 'tiktok', label: 'TikTok Shop' },
] as const satisfies readonly { id: Platform; label: string }[];

const authorizationSchema = z.object({
  authorizationUrl: z.url({ protocol: /^https$/ }),
});

async function getStores(signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .from('marketplace_stores')
    .select('id, platform, display_name, external_shop_id')
    .order('display_name')
    .order('id')
    .abortSignal(signal);
  if (error) throw new Error('Failed to load marketplace stores.');
  return data.filter((store) => store.platform !== 'manual');
}

async function startAuthorization(platform: Platform) {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    `marketplace-authorization/${platform}`,
    { method: 'POST' },
  );
  if (error instanceof FunctionsHttpError) {
    const response: Response = error.context;
    if (response.status === 401)
      throw new Error('Sesi berakhir. Masuk kembali untuk melanjutkan.');
    if (response.status === 403)
      throw new Error(
        'Akun Anda belum memiliki akses untuk menghubungkan toko.',
      );
    if (response.status === 502)
      throw new Error(
        'Tautan otorisasi gagal dibuat. Hubungi pengelola untuk memeriksa pengaturan marketplace.',
      );
  }
  const result = authorizationSchema.safeParse(data);
  if (error || !result.success) {
    throw new Error('Tautan otorisasi belum tersedia. Coba lagi.');
  }
  return result.data.authorizationUrl;
}

function MarketplaceCard({
  platform,
  label,
  stores,
}: {
  platform: Platform;
  label: string;
  stores: MarketplaceStore[] | undefined;
}) {
  const pullStatus = useOrderPullStatus();
  const authorization = useMutation({
    mutationFn: () => startAuthorization(platform),
  });

  return (
    <section
      aria-labelledby={`${platform}-heading`}
      className="flex flex-col rounded-2xl border bg-card"
    >
      <div className="flex items-center gap-3 border-b px-5 py-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
          <Store aria-hidden className="size-5" />
        </span>
        <h2 className="text-lg font-semibold" id={`${platform}-heading`}>
          {label}
        </h2>
      </div>
      <div className="flex-1 px-5 py-4">
        {stores?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Belum ada toko terhubung.
          </p>
        )}
        {stores && stores.length > 0 && (
          <ul aria-label={`Toko ${label} yang terhubung`} className="divide-y">
            {stores.map((store) => (
              <li key={store.id} className="py-3 first:pt-0 last:pb-0">
                <p className="font-medium wrap-anywhere">
                  {store.display_name}
                </p>
                <p className="text-sm text-muted-foreground wrap-anywhere">
                  ID toko {store.external_shop_id}
                </p>
                <StoreOrderPull
                  storeId={store.id}
                  storeName={store.display_name}
                  job={pullStatus.data?.find(
                    (job) => job.store_id === store.id,
                  )}
                />
                <StoreShipping
                  storeId={store.id}
                  storeName={store.display_name}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-3 border-t px-5 py-4">
        {authorization.isError && (
          <p
            role="alert"
            className="rounded-lg bg-danger p-3 text-sm text-danger-foreground"
          >
            {authorization.error.message}
          </p>
        )}
        {authorization.isSuccess && (
          <p role="status" className="text-sm text-muted-foreground">
            Tautan berlaku 15 menit. Setelah otorisasi berhasil, Anda akan
            kembali ke halaman ini.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {authorization.isSuccess && (
            <Button asChild>
              <a href={authorization.data} rel="noreferrer">
                Buka otorisasi {label}
                <ExternalLink aria-hidden />
              </a>
            </Button>
          )}
          <Button
            type="button"
            variant={authorization.isSuccess ? 'outline' : 'default'}
            disabled={authorization.isPending}
            aria-busy={authorization.isPending}
            onClick={() => authorization.mutate()}
          >
            <Link2 aria-hidden />
            {authorization.isPending
              ? 'Menyiapkan tautan…'
              : authorization.isSuccess
                ? 'Buat tautan baru'
                : `Hubungkan ${label}`}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function MarketplaceStoresPage() {
  const stores = useQuery({
    queryKey: ['marketplace-store-details'],
    queryFn: ({ signal }) => getStores(signal),
    refetchOnWindowFocus: 'always',
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Toko Marketplace</h1>
          <p className="mt-2 text-sm text-muted-foreground sm:text-base">
            Hubungkan toko agar pesanan masuk ke WMS.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void stores.refetch()}
          disabled={stores.isFetching}
        >
          <RefreshCw aria-hidden />
          {stores.isFetching ? 'Memuat toko…' : 'Muat ulang daftar'}
        </Button>
      </header>
      {stores.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat daftar toko…
        </p>
      )}
      {stores.isError && (
        <p
          role="alert"
          className="rounded-lg bg-danger p-3 text-sm text-danger-foreground"
        >
          Daftar toko gagal dimuat. Coba muat ulang daftar.
        </p>
      )}
      <div className="grid items-stretch gap-4 md:grid-cols-2">
        {platforms.map(({ id, label }) => (
          <MarketplaceCard
            key={id}
            platform={id}
            label={label}
            stores={stores.data?.filter((store) => store.platform === id)}
          />
        ))}
      </div>
    </div>
  );
}
