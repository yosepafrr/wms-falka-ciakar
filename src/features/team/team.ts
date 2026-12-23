import { queryOptions } from '@tanstack/react-query';
import { getSupabaseClient } from '@/lib/supabase/client';

export type Job = 'cutter' | 'sewer';

export const jobLabels: Record<Job, string> = {
  sewer: 'Penjahit',
  cutter: 'Tukang potong',
};

/** Penjahit dan tukang potong. Kuncinya di bawah production-board agar jumlah yang dipegang ikut segar. */
export const teamQuery = queryOptions({
  queryKey: ['production-board', 'team'],
  async queryFn({ signal }) {
    const { data, error } = await getSupabaseClient()
      .rpc('get_team_members')
      .abortSignal(signal);
    if (error) throw new Error('Could not read the team.');
    return data;
  },
});
