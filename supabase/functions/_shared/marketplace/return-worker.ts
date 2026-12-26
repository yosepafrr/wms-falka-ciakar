import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import {
  type CatalogRequest,
  externalId,
  type ReturnProvider,
  type ReturnTracking,
  SyncError,
  validated,
} from './contracts.ts';
import { rpc } from './database.ts';
import {
  connectionClaimSchema,
  loadMarketplaceTokens,
  providers,
} from './worker.ts';

const syncClaim = connectionClaimSchema.extend({
  storeId: z.uuid(),
  claimId: z.uuid(),
  phase: z.enum(['list', 'track']),
  windowFrom: z.string(),
  windowTo: z.string(),
  cursor: z.string().nullable(),
  returnIds: z.array(externalId),
});

async function trackReturns(
  provider: ReturnProvider,
  request: CatalogRequest,
  returnIds: string[],
) {
  const tracking: ReturnTracking[] = [];
  for (const id of returnIds) {
    // Entri kosong tetap dikirim agar retur ini tidak dibaca berulang pada putaran yang sama.
    let entry: ReturnTracking = {
      id,
      logisticsStatus: null,
      updatedAt: null,
      trackingNumber: null,
      viaMarketplace: null,
    };
    try {
      entry = (await provider.getReturnTracking?.(request, id)) ?? entry;
    } catch (error) {
      // Retur yang belum dikirim pembeli belum punya posisi paket.
      if (
        !(error instanceof SyncError) ||
        error.reason === 'provider_unavailable'
      )
        throw error;
      console.warn('Return tracking is unavailable.', { reason: error.reason });
    }
    tracking.push(entry);
  }
  return tracking;
}

/** Hanya membaca. Persetujuan dan penolakan retur tetap dilakukan di Seller Center. */
export async function processReturnSyncJobs(
  database: SupabaseClient,
  deadline: number,
) {
  let steps = 0;
  for (let index = 0; index < 10 && Date.now() < deadline; index++) {
    const next = await rpc(database, 'claim_return_sync_job');
    if (next === null) break;
    const job = validated(syncClaim, next);
    const claim = { p_store_id: job.storeId, p_claim_id: job.claimId };
    try {
      const { accessToken } = await loadMarketplaceTokens(database, job);
      const provider: ReturnProvider = providers[job.platform];
      const request = {
        shopId: job.shopId,
        shopCipher: job.shopCipher,
        accessToken,
      };
      let saved: unknown;
      if (job.phase === 'track') {
        saved = await rpc(database, 'complete_return_tracking', {
          ...claim,
          p_tracking: await trackReturns(provider, request, job.returnIds),
        });
      } else {
        const { returns, nextCursor } = await provider.listReturns(
          request,
          { from: job.windowFrom, to: job.windowTo },
          job.cursor,
        );
        saved = await rpc(database, 'complete_return_sync_page', {
          ...claim,
          p_returns: returns,
          p_next_cursor: nextCursor,
        });
      }
      if (saved === true) steps++;
    } catch (error) {
      const reason =
        error instanceof SyncError ? error.reason : 'return_sync_error';
      console.warn('Marketplace return sync failed.', {
        platform: job.platform,
        storeId: job.storeId,
        reason,
      });
      await rpc(database, 'fail_return_sync_job', {
        ...claim,
        p_reason: reason,
      });
    }
  }
  return steps;
}
