import { z } from 'zod';
import { getSupabaseClient } from '@/lib/supabase/client';

const count = z.number().int().nonnegative();
const dailySchema = z.object({
  date: z.iso.date(),
  shopee: count,
  tiktok: count,
  // Kosong selama migrasi pesanan manual belum diterapkan.
  manual: count.default(0),
});
export type DailyOrders = z.infer<typeof dailySchema>;

const summarySchema = z.object({
  stages: z.object({ ready: count, arranged: count, packed: count }),
  attention: z.object({
    // Kosong selama migrasi penanda pembatalan belum diterapkan.
    cancel_request: count.default(0),
    overdue: count,
    today: count,
    unprinted: count,
    message: count,
  }),
  production: z.object({
    cut: count,
    sew: count,
    sewing: count,
    finishing: count,
  }),
  shortageTotal: count,
  shortages: z.array(
    z.object({ sku: z.string(), product: z.string(), quantity: count }),
  ),
  daily: z.array(dailySchema),
  stores: z
    .array(
      z.object({
        platform: z.string(),
        total: count,
        lastSyncedAt: z.string().nullable(),
      }),
    )
    .nullable(),
});

export async function getDashboardSummary(signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .rpc('get_dashboard_summary')
    .abortSignal(signal);
  if (error) throw new Error('Could not read the dashboard summary.');
  return summarySchema.parse(data);
}
