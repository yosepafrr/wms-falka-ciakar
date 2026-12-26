import { marketplaceDatabase } from '../_shared/marketplace/database.ts';
import { validInternalSecret } from '../_shared/marketplace/security.ts';
import { processMarketplaceEvents } from '../_shared/marketplace/worker.ts';
import { processCatalogJobs } from '../_shared/marketplace/catalog-worker.ts';
import { sendOrderPush } from '../_shared/push.ts';
import { processOrderPullJobs } from '../_shared/marketplace/order-pull-worker.ts';
import { processReturnSyncJobs } from '../_shared/marketplace/return-worker.ts';

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'POST' } });
  }
  try {
    if (!(await validInternalSecret(request, 'MARKETPLACE_WORKER_SECRET'))) {
      return new Response(null, { status: 401 });
    }
    const database = marketplaceDatabase();
    const deadline = Date.now() + 20_000;
    const processed = await processMarketplaceEvents(database, deadline);
    const orderPullPages = await processOrderPullJobs(database, deadline);
    return Response.json({
      processed,
      pushSent: await sendOrderPush(database),
      orderPullPages,
      returnSteps: await processReturnSyncJobs(database, deadline),
      catalogProcessed: await processCatalogJobs(database, deadline),
    });
  } catch {
    console.error('Marketplace worker request failed.');
    return new Response(null, { status: 503 });
  }
});
