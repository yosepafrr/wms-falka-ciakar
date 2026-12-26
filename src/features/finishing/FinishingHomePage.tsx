import { useQuery } from '@tanstack/react-query';
import { CircleCheck, ClipboardCheck, Undo2, Wrench } from 'lucide-react';
import {
  LoadError,
  PicHome,
  Section,
  TodayTarget,
  WorkCounts,
  type DeadlineStages,
} from '@/features/production/PicHome';
import { getSupabaseClient } from '@/lib/supabase/client';
import { HistoryList } from './HistoryList';

const stageInfo: DeadlineStages = {
  finishing: {
    label: 'Menunggu diperiksa',
    to: '/finishing/check',
    sewers: 'SKU ini dijahit',
  },
};

function Deadlines() {
  const deadlines = useQuery({
    queryKey: ['production-board', 'finishing-deadlines'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_finishing_deadlines')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the deadlines.');
      return data;
    },
    refetchInterval: 30_000,
  });
  return (
    <TodayTarget deadlines={deadlines} stages={stageInfo}>
      Periksa barang ini lebih dulu supaya pesanannya tidak batal otomatis.
      Batas kirimnya sudah lewat atau tinggal kurang dari 48 jam.
    </TodayTarget>
  );
}

function Counts() {
  const counts = useQuery({
    queryKey: ['production-board', 'finishing-counts'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_finishing_counts')
        .abortSignal(signal)
        .single();
      if (error) throw new Error('Could not read the finishing counts.');
      return data;
    },
    refetchInterval: 15_000,
  });
  return (
    <Section id="finishing-counts" title="Pekerjaan sekarang">
      {counts.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat pekerjaan…
        </p>
      )}
      {counts.isError && (
        <LoadError onRetry={counts.refetch}>
          Jumlah pekerjaan gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
        </LoadError>
      )}
      {counts.data && (
        <WorkCounts
          items={[
            {
              to: '/finishing/check',
              label: 'Menunggu diperiksa',
              total: counts.data.waiting,
              Icon: ClipboardCheck,
            },
            {
              to: '/finishing/rework',
              label: 'Sedang diperbaiki',
              total: counts.data.reworking,
              Icon: Wrench,
            },
            {
              to: '/finishing/history',
              label: 'Lolos hari ini',
              total: counts.data.passed_today,
              Icon: CircleCheck,
            },
            {
              to: '/finishing/history',
              label: 'Dikembalikan hari ini',
              total: counts.data.returned_today,
              Icon: Undo2,
            },
          ]}
        />
      )}
    </Section>
  );
}

export function FinishingHomePage() {
  return (
    <PicHome account="PIC FINISHING">
      <Deadlines />
      <Counts />
      <Section id="finishing-latest" title="Terakhir diperiksa">
        <HistoryList limit={3} />
      </Section>
    </PicHome>
  );
}
