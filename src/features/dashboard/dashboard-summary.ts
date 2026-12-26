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

const autoCancelSchema = z.object({
  today: count,
  tomorrow: count,
  orders: z.array(
    z.object({
      id: z.uuid(),
      externalOrderId: z.string(),
      platform: z.string(),
      storeName: z.string(),
      group: z.string(),
      today: z.boolean(),
      // Hanya TikTok Shop yang mengirim waktunya.
      cancelBy: z.string().nullable(),
    }),
  ),
});
export type AutoCancel = z.infer<typeof autoCancelSchema>;

const summarySchema = z.object({
  // Kosong selama migrasi batal otomatis belum diterapkan.
  autoCancel: autoCancelSchema.optional(),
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
