import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getSupabaseClient } from '@/lib/supabase/client';

/** Data yang ikut berubah saat pesanan berubah. */
export const orderKeys = [
  'marketplace-orders',
  'marketplace-order-counts',
  'order-detail',
  'order-notifications',
  'packing-queue',
  'packing-counts',
  'packed-orders',
  'production-board',
  'sewing-queue',
  'stock-levels',
  'dashboard-summary',
];

/**
 * Memuat ulang data yang sedang tampil ketika pesanan berubah. Isi siaran tidak dipakai langsung,
 * jadi event ganda atau tidak berurutan tetap menghasilkan data terbaru dari server.
 */
export function useOrderRealtime(enabled: boolean) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const client = getSupabaseClient();
    let timer: number | undefined;
    function refresh() {
      if (timer !== undefined) return;
      // Beberapa pesanan yang masuk bersamaan cukup memicu satu pembaruan.
      timer = window.setTimeout(() => {
        timer = undefined;
        for (const key of orderKeys)
          void queryClient.invalidateQueries({ queryKey: [key] });
      }, 500);
    }
    const channel = client
      .channel('warehouse-orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        refresh,
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'order_notifications' },
        refresh,
      )
      .subscribe((status) => {
        // Selaraskan perubahan yang terlewat saat koneksi terputus.
        if (status === 'SUBSCRIBED') refresh();
      });
    return () => {
      window.clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [enabled, queryClient]);
}
