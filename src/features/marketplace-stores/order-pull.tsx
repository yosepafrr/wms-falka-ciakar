import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';

type PullStatus =
  Database['public']['Functions']['order_pull_status']['Returns'][number];

const dayOptions = [
  { value: '1', label: '1 hari terakhir' },
  { value: '3', label: '3 hari terakhir' },
  { value: '7', label: '7 hari terakhir' },
  { value: '15', label: '15 hari terakhir' },
] as const;
type DayOption = (typeof dayOptions)[number]['value'];

const pullDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
const pullNumber = new Intl.NumberFormat('id-ID');

const errorLabels: Record<string, string> = {
  provider_rejected:
    'Marketplace menolak permintaan. Periksa izin aplikasi atau otorisasi ulang toko.',
  provider_unavailable: 'Marketplace sedang tidak dapat dihubungi.',
  invalid_provider_response: 'Respons marketplace tidak dapat dibaca.',
  authorization_changed: 'Otorisasi toko berubah saat menarik pesanan.',
  lease_expired: 'Pemrosesan terhenti sebelum selesai.',
};

const pullStatusKey = ['order-pull-status'];

export function useOrderPullStatus() {
  return useQuery({
    queryKey: pullStatusKey,
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('order_pull_status')
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
    refetchInterval: ({ state }) =>
      state.data?.some((job) => isRunning(job)) ? 4_000 : 30_000,
  });
}

export function isRunning(job: PullStatus) {
  return (
    job.status === 'pending' ||
    job.status === 'processing' ||
    (job.status === 'completed' &&
      job.saved_orders + job.failed_orders < job.found_orders)
  );
}

export function describe(job: PullStatus) {
  const range = `${pullDate.format(new Date(job.window_from))} – ${pullDate.format(new Date(job.window_to))} WIB`;
  const found = pullNumber.format(job.found_orders);
  if (job.status === 'pending' || job.status === 'processing') {
    return job.last_error
      ? `Mencoba lagi menarik pesanan ${range}. ${found} pesanan ditemukan sejauh ini.`
      : `Menarik pesanan ${range}. ${found} pesanan ditemukan sejauh ini.`;
  }
  if (job.status === 'failed') {
    return `Tarik pesanan gagal. ${errorLabels[job.last_error ?? ''] ?? 'Coba lagi beberapa saat lagi.'}`;
  }
  const progress = `${pullNumber.format(job.saved_orders)} dari ${found} pesanan tersimpan`;
  const failures = job.failed_orders
    ? ` ${pullNumber.format(job.failed_orders)} gagal.`
    : '';
  return `${isRunning(job) ? 'Memproses detail' : 'Selesai'} ${range}. ${progress}.${failures}`;
}

export function StoreOrderPull({
  storeId,
  storeName,
  job,
}: {
  storeId: string;
  storeName: string;
  job: PullStatus | undefined;
}) {
  const queryClient = useQueryClient();
  const [days, setDays] = useState<DayOption>('3');
  const pull = useMutation({
    async mutationFn() {
      const { data, error } = await getSupabaseClient().rpc(
        'request_order_pull',
        { p_store_id: storeId, p_days: Number(days) },
      );
      if (error) throw error;
      return data;
    },
    async onSuccess(queued) {
      toast.success(
        queued
          ? 'Tarik pesanan masuk antrean.'
          : 'Tarik pesanan untuk toko ini masih berjalan.',
      );
      await queryClient.invalidateQueries({ queryKey: pullStatusKey });
    },
    onError() {
      toast.error('Tarik pesanan gagal dijadwalkan. Coba lagi.');
    },
  });
  const running = job ? isRunning(job) : false;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select<DayOption>
          aria-label={`Rentang tarik pesanan ${storeName}`}
          className="min-w-44"
          value={days}
          options={dayOptions}
          onValueChange={setDays}
          disabled={pull.isPending || running}
        />
        <Button
          type="button"
          variant="outline"
          disabled={pull.isPending || running}
          aria-busy={pull.isPending || running}
          onClick={() => pull.mutate()}
        >
          <Download aria-hidden />
          {running ? 'Sedang menarik…' : 'Tarik pesanan'}
        </Button>
      </div>
      {job && (
        <p
          role="status"
          className={
            job.status === 'failed'
              ? 'rounded-lg bg-danger p-2 text-sm text-danger-foreground'
              : 'text-sm text-muted-foreground'
          }
        >
          {describe(job)}
        </p>
      )}
    </div>
  );
}
