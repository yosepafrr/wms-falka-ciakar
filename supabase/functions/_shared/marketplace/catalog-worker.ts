import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import { externalId, SyncError, validated } from './contracts.ts';
import { rpc } from './database.ts';
import {
  connectionClaimSchema,
  loadMarketplaceTokens,
  providers,
} from './worker.ts';

const catalogClaim = connectionClaimSchema.extend({
  storeId: z.uuid(),
  productId: z.union([z.literal(''), externalId]),
  cursor: z.string().nullable(),
  claimId: z.uuid(),
});

export async function processCatalogJobs(
  database: SupabaseClient,
  deadline: number,
) {
  let processed = 0;
  for (let index = 0; index < 12 && Date.now() < deadline; index++) {
    const next = await rpc(database, 'claim_catalog_job');
    if (next === null) break;
    const job = validated(catalogClaim, next);
    const claim = {
      p_store_id: job.storeId,
      p_product_id: job.productId,
      p_claim_id: job.claimId,
    };
    try {
      const { accessToken } = await loadMarketplaceTokens(database, job);
      const provider = providers[job.platform];
      const auth = {
        shopId: job.shopId,
        shopCipher: job.shopCipher,
        accessToken,
      };
      if (job.productId) {
        const product = await provider.getProduct(auth, job.productId);
        if (
          await rpc(database, 'complete_catalog_job', {
            ...claim,
            p_product: product,
          })
        )
          processed++;
      } else {
        const { ids, nextCursor } = await provider.listProducts(
          auth,
          job.cursor,
        );
        await rpc(database, 'complete_catalog_job', {
          ...claim,
          p_discovered_ids: ids,
          p_next_cursor: nextCursor,
        });
      }
    } catch (error) {
      const reason =
        error instanceof SyncError ? error.reason : 'catalog_processing_error';
      console.warn('Marketplace catalog processing failed.', {
        platform: job.platform,
        storeId: job.storeId,
        reason,
      });
      await rpc(database, 'fail_catalog_job', { ...claim, p_reason: reason });
    }
  }
  return processed;
}
