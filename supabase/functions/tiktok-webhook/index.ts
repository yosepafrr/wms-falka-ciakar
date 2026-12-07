import { marketplaceWebhook } from '../_shared/marketplace/webhook.ts';

Deno.serve(marketplaceWebhook('tiktok'));
