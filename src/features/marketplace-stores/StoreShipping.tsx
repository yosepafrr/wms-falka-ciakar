import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getSupabaseClient } from '@/lib/supabase/client';

/** Izin aksi tulis pengiriman ke marketplace, per toko (ADR-020). */
export function StoreShipping({
  storeId,
  storeName,
}: {
  storeId: string;
  storeName: string;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const allowed = useQuery({
    queryKey: ['shipping-stores'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_shipping_stores')
        .abortSignal(signal);
      if (error) throw new Error('Could not read shipping access.');
      return data.map((row) => row.store_id);
    },
  });
  const enabled = allowed.data?.includes(storeId) ?? false;
  const change = useMutation({
    async mutationFn(next: boolean) {
      const { error } = await getSupabaseClient().rpc('set_store_shipping', {
        p_store_id: storeId,
        p_enabled: next,
      });
      if (error)
        throw new Error('Izin atur pengiriman gagal disimpan. Coba lagi.');
      return next;
    },
    async onSuccess(next) {
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: ['shipping-stores'] });
      toast.success(
        next
          ? `Atur pengiriman diizinkan untuk ${storeName}.`
          : `Atur pengiriman dimatikan untuk ${storeName}.`,
      );
    },
    onError(error) {
      toast.error(error.message);
    },
  });

  if (!allowed.isSuccess)
    return allowed.isError ? (
      <p className="mt-3 text-sm text-danger-foreground">
        Izin atur pengiriman gagal dimuat.
      </p>
    ) : null;
  if (confirming)
    return (
      <div
        role="group"
        aria-label={`Konfirmasi izin atur pengiriman ${storeName}`}
        className="mt-3 space-y-2 rounded-md bg-warning p-3 text-sm text-warning-foreground"
      >
        <p>
          Admin Gudang, Owner, dan Super Admin akan bisa mengatur pengiriman
          pesanan toko ini langsung ke marketplace dari WMS. Izinkan?
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={change.isPending}
            onClick={() => change.mutate(true)}
          >
            {change.isPending ? 'Menyimpan…' : 'Izinkan'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={change.isPending}
            onClick={() => setConfirming(false)}
          >
            Batal
          </Button>
        </div>
      </div>
    );
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
      <p>
        Atur pengiriman dari WMS:{' '}
        <span className="font-semibold">
          {enabled ? 'Diizinkan' : 'Tidak diizinkan'}
        </span>
      </p>
      <Button
        type="button"
        variant="outline"
        aria-label={`${enabled ? 'Matikan' : 'Izinkan'} atur pengiriman ${storeName}`}
        disabled={change.isPending}
        onClick={() => (enabled ? change.mutate(false) : setConfirming(true))}
      >
        {enabled ? 'Matikan' : 'Izinkan'}
      </Button>
    </div>
  );
}
