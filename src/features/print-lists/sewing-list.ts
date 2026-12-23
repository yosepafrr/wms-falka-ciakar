import { queryOptions } from '@tanstack/react-query';
import { getSupabaseClient } from '@/lib/supabase/client';
import { sewRowsSchema } from './print-lists';

/** Potongan yang belum dicetak. Ikut dimuat ulang bersama antrian jahit. */
export const sewingListQuery = queryOptions({
  queryKey: ['sewing-queue', 'sewing-list'],
  async queryFn({ signal }) {
    const { data, error } = await getSupabaseClient()
      .rpc('get_sewing_list')
      .abortSignal(signal);
    if (error) throw new Error('Could not read the sewing list.');
    return sewRowsSchema.parse(data);
  },
});
