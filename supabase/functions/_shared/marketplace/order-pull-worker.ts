import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import { SyncError, validated } from './contracts.ts';
import { rpc } from './database.ts';
import {
  connectionClaimSchema,
  loadMarketplaceTokens,
  providers,
} from './worker.ts';

const pullClaim = connectionClaimSchema.extend({
  storeId: z.uuid(),
  claimId: z.uuid(),
  windowFrom: z.string(),
  windowTo: z.string(),
  cursor: z.string().nullable(),
});

// Setiap halaman daftar pesanan masuk ke antrean event; detailnya diproses worker pesanan.
export async function processOrderPullJobs(
  database: SupabaseClient,
  deadline: number,
) {
  let pages = 0;
  for (let index = 0; index < 10 && Date.now() < deadline; index++) {
    const next = await rpc(database, 'claim_order_pull_job');
    if (next === null) break;
    const job = validated(pullClaim, next);
    const claim = { p_store_id: job.storeId, p_claim_id: job.claimId };
    try {
      const { accessToken } = await loadMarketplaceTokens(database, job);
      const { ids, nextCursor } = await providers[job.platform].listOrders(
        { shopId: job.shopId, shopCipher: job.shopCipher, accessToken },
        { from: job.windowFrom, to: job.windowTo },
        job.cursor,
      );
      if (
        await rpc(database, 'complete_order_pull_page', {
          ...claim,
          p_order_ids: ids,
          p_next_cursor: nextCursor,
        })
      )
        pages++;
    } catch (error) {
      const reason =
        error instanceof SyncError ? error.reason : 'order_pull_error';
      console.warn('Marketplace order pull failed.', {
        platform: job.platform,
        storeId: job.storeId,
        reason,
      });
      await rpc(database, 'fail_order_pull_job', {
        ...claim,
        p_reason: reason,
      });
    }
  }
  return pages;
}
