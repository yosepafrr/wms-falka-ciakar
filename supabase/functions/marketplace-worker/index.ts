import { marketplaceDatabase } from '../_shared/marketplace/database.ts';
import { validInternalSecret } from '../_shared/marketplace/security.ts';
import { processMarketplaceEvents } from '../_shared/marketplace/worker.ts';

Deno.serve(async (request) => {
  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { allow: 'POST' } });
  try {
    if (!(await validInternalSecret(request, 'MARKETPLACE_WORKER_SECRET')))
      return new Response(null, { status: 401 });
    return Response.json({
      processed: await processMarketplaceEvents(marketplaceDatabase()),
    });
  } catch {
    console.error('Marketplace worker request failed.');
    return new Response(null, { status: 503 });
  }
});
