import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ShoppingBag, Store } from 'lucide-react';
import { useOutletContext } from 'react-router';
import type { Profile } from '@/features/auth/RequireProfile';
import { hasManagementAccess } from '@/features/auth/roles';
import { getSupabaseClient } from '@/lib/supabase/client';
import { RecentOrders } from './RecentOrders';

const operationalDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'full',
  timeZone: 'Asia/Jakarta',
});

const marketplaces = [
  {
    platform: 'shopee',
    name: 'Shopee',
    icon: ShoppingBag,
    iconClass:
      'bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  },
  {
    platform: 'tiktok',
    name: 'TikTok Shop',
    icon: Store,
    iconClass:
      'bg-slate-100 text-slate-700 dark:bg-accent dark:text-accent-foreground',
  },
];

export function DashboardPage() {
  const showConnections = hasManagementAccess(useOutletContext<Profile>().role);
  const stores = useQuery({
    enabled: showConnections,
    queryKey: ['marketplace-stores'],
    queryFn: async ({ signal }) => {
      const { data, error } = await getSupabaseClient()
        .from('marketplace_stores')
        .select('platform')
        .abortSignal(signal);
      if (error) throw new Error('Could not read marketplace stores.');
      return data;
    },
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {showConnections ? 'Dasbor gudang' : 'Daftar Pesanan'}
          </h1>
          {showConnections && (
            <p className="mt-2 text-sm text-muted-foreground">
              Pantau pesanan dan koneksi toko marketplace.
            </p>
          )}
        </div>
        <p className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
          <CalendarDays aria-hidden className="size-4" />
          {operationalDate.format(new Date())}
        </p>
      </div>

      <RecentOrders />

      {showConnections && (
        <section aria-labelledby="marketplaces-heading">
          <h2
            id="marketplaces-heading"
            className="mb-3 text-base font-semibold"
          >
            Koneksi marketplace
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {marketplaces.map(({ platform, name, icon: Icon, iconClass }) => (
              <li
                key={name}
                className="flex items-center gap-3 rounded-xl border bg-card p-4"
              >
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-lg ${iconClass}`}
                >
                  <Icon aria-hidden className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-medium">{name}</p>
                  <p className="text-sm text-muted-foreground">
                    {stores.isPending && 'Memuat toko…'}
                    {stores.isError && 'Toko gagal dimuat'}
                    {stores.isSuccess &&
                      `${new Intl.NumberFormat('id-ID').format(stores.data.filter((shop) => shop.platform === platform).length)} toko terdaftar`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
