import assert from 'node:assert/strict';
import { shopee } from '../_shared/marketplace/shopee.ts';
import { tiktok } from '../_shared/marketplace/tiktok.ts';

Deno.test(
  'Order details preserve product identity and tolerate unavailable thumbnails',
  async () => {
    const config = {
      SHOPEE_ENVIRONMENT: 'test',
      SHOPEE_PARTNER_ID: '999999',
      SHOPEE_PARTNER_KEY: 'fixture-shopee-key',
      TIKTOK_APP_KEY: 'fixture-tiktok-key',
      TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
    };
    const previous = Object.keys(config).map(
      (key) => [key, Deno.env.get(key)] as const,
    );
    const originalFetch = globalThis.fetch;
    const imageUrl = 'https://cdn.example.test/navy-shirt.jpg';
    const snapshot = {
      shopId: '123',
      shopCipher: 'fixture-shop',
      orderId: 'test-order',
      accessToken: 'fixture-token',
    };
    const times = { create_time: 1796652000, update_time: 1796652000 };

    try {
      for (const [key, value] of Object.entries(config))
        Deno.env.set(key, value);
      globalThis.fetch = async (input, init) => {
        const url = new URL(new Request(input, init).url);
        if (url.hostname === 'openplatform.sandbox.test-stable.shopee.sg') {
          assert.equal(
            url.searchParams.get('response_optional_fields'),
            'item_list,package_list,shipping_carrier',
          );
          const item = {
            item_id: 'LARGE_ITEM_ID',
            model_id: 4321,
            item_name: 'Kemeja Shopee',
            model_name: 'Navy, XL',
            item_sku: 'PARENT-SKU',
            model_sku: 'KMJ-NVY-XL',
            model_quantity_purchased: 2,
          };
          const body = JSON.stringify({
            response: {
              order_list: [
                {
                  ...times,
                  order_sn: snapshot.orderId,
                  order_status: 'READY_TO_SHIP',
                  item_list: [
                    { ...item, image_info: { image_url: imageUrl } },
                    {
                      ...item,
                      item_id: undefined,
                      model_id: undefined,
                      model_sku: null,
                      item_sku: null,
                    },
                  ],
                },
              ],
            },
          });
          return new Response(
            body.replace('"LARGE_ITEM_ID"', '1729582718312380123'),
          );
        }
        assert.equal(url.pathname, '/order/202309/orders');
        const item = {
          product_id: '1729582718312380123',
          sku_id: '2729382476852921560',
          product_name: 'Kemeja TikTok',
          sku_name: 'Navy, XL',
          seller_sku: 'KMJ-NVY-XL',
        };
        return Response.json({
          code: 0,
          data: {
            orders: [
              {
                ...times,
                id: snapshot.orderId,
                status: 'AWAITING_SHIPMENT',
                line_items: [
                  { ...item, sku_image: imageUrl },
                  {
                    ...item,
                    sku_image: 'http://cdn.example.test/insecure.jpg',
                  },
                ],
              },
            ],
          },
        });
      };

      const shopeeItems = (await shopee.getOrder(snapshot)).items;
      const tiktokItems = (await tiktok.getOrder(snapshot)).items;
      assert.deepEqual(shopeeItems[0], {
        product: 'Kemeja Shopee',
        variant: 'Navy, XL',
        sku: 'KMJ-NVY-XL',
        quantity: 2,
        productId: '1729582718312380123',
        variantId: '4321',
        imageUrl,
      });
      assert.equal(shopeeItems[1].sku, null);
      assert.equal(shopeeItems[1].productId, null);
      assert.equal(shopeeItems[1].imageUrl, null);
      assert.deepEqual(tiktokItems[0], {
        product: 'Kemeja TikTok',
        variant: 'Navy, XL',
        sku: 'KMJ-NVY-XL',
        quantity: 1,
        productId: '1729582718312380123',
        variantId: '2729382476852921560',
        imageUrl,
      });
      assert.equal(tiktokItems[1].imageUrl, null);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [key, value] of previous) {
        if (value === undefined) Deno.env.delete(key);
        else Deno.env.set(key, value);
      }
    }
  },
);
