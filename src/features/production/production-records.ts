import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getSupabaseClient } from '@/lib/supabase/client';

/** Muat ulang semua angka yang terpengaruh catatan produksi. */
export function useRefreshProduction() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        'production-board',
        'sewing-queue',
        'packing-queue',
        'stock-levels',
        'stock-movements',
        'dashboard-summary',
      ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
}

export function useCancelProduction() {
  const refresh = useRefreshProduction();
  return useMutation({
    async mutationFn({ id }: { id: string; manual?: boolean }) {
      const { error } = await getSupabaseClient().rpc('cancel_production', {
        p_movement_id: id,
      });
      if (!error) return;
      if (error.message.includes('already used'))
        throw new Error(
          'Barangnya sudah dipakai tahap berikutnya. Batalkan dulu catatan di tahap itu.',
        );
      if (error.message.includes('already cancelled'))
        throw new Error('Catatan ini sudah dibatalkan.');
      if (error.message.includes('access'))
        throw new Error('Akun Anda tidak dapat membatalkan catatan ini.');
      throw new Error(
        'Pembatalan gagal disimpan. Periksa koneksi Anda, lalu coba lagi.',
      );
    },
    async onSuccess(_, { manual }) {
      await refresh();
      toast.success(
        manual
          ? 'Hanca manual dibatalkan.'
          : 'Dibatalkan. Barang kembali ke proses sebelumnya.',
      );
    },
    onError: (error) => toast.error(error.message),
  });
}

/** Antrian potong manual yang belum selesai. */
export function useCutRequests(enabled = true) {
  return useQuery({
    queryKey: ['production-board', 'cut-requests'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_cut_requests')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the cut requests.');
      return data;
    },
    enabled,
    refetchInterval: 15_000,
  });
}
