import assert from 'node:assert/strict';
import { shopee } from '../_shared/marketplace/shopee.ts';
import { tiktok } from '../_shared/marketplace/tiktok.ts';
import { signHex } from '../_shared/marketplace/security.ts';

Deno.test(
  'Catalog adapters page through product IDs and preserve grouped variant snapshots',
  async () => {
    const config = {
      SHOPEE_ENVIRONMENT: 'test',
      SHOPEE_PARTNER_ID: '123',
      SHOPEE_PARTNER_KEY: 'fixture-shopee',
      TIKTOK_APP_KEY: 'fixture-tiktok',
      TIKTOK_APP_SECRET: 'fixture-tiktok-secret',
    };
    const previous = Object.keys(config).map(
      (key) => [key, Deno.env.get(key)] as const,
    );
    const originalFetch = globalThis.fetch;
    const shop = {
      shopId: '44',
      shopCipher: 'fixture-cipher',
      accessToken: 'fixture-access',
    };
    const id = '8999999999999999999';
    const photo = 'https://images.example.test/product.png';
    try {
      for (const [key, value] of Object.entries(config))
        Deno.env.set(key, value);
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.pathname.endsWith('get_item_list')) {
          assert.equal(url.searchParams.get('item_status'), 'NORMAL');
          const offset = url.searchParams.get('offset');
          assert(offset === '0' || offset === '100');
          return new Response(
            `{"response":{"item":[{"item_id":${id}}],"has_next_page":${
              offset === '0'
            },"next_offset":100}}`,
          );
        }
        if (url.pathname.endsWith('get_item_base_info')) {
          assert.equal(url.searchParams.get('item_id_list'), id);
          return Response.json({
            response: {
              item_list: [
                {
                  item_id: id,
                  item_name: 'Kemeja Shopee',
                  item_status: 'NORMAL',
                  has_model: true,
                  image: { image_url_list: [photo] },
                },
              ],
            },
          });
        }
        if (url.pathname.endsWith('get_model_list')) {
          assert.equal(url.searchParams.get('item_id'), id);
          return Response.json({
            response: {
              tier_variation: [
                {
                  option_list: [{ option: 'Putih' }, { option: 'Navy' }],
                },
              ],
              model: [
                {
                  model_id: 1,
                  tier_index: [0],
                  model_sku: 'WHITE',
                  price_info: [{ current_price: 100000, currency: 'IDR' }],
                },
                {
                  model_id: 2,
                  tier_index: [1],
                  model_sku: 'NAVY',
                  stock_info_v2: { summary_info: { total_available_stock: 0 } },
                },
              ],
            },
          });
        }
        assert.equal(
          request.headers.get('x-tts-access-token'),
          shop.accessToken,
        );
        assert.equal(url.searchParams.get('shop_cipher'), shop.shopCipher);
        if (url.pathname.endsWith('/search')) {
          const body = await request.text();
          const signature = url.searchParams.get('sign');
          url.searchParams.delete('sign');
          url.searchParams.sort();
          const signed =
            url.pathname +
            Array.from(url.searchParams, ([key, value]) => key + value).join(
              '',
            ) +
            body;
          assert.equal(request.method, 'POST');
          assert.equal(
            signature,
            await signHex(
              config.TIKTOK_APP_SECRET,
              config.TIKTOK_APP_SECRET + signed + config.TIKTOK_APP_SECRET,
            ),
          );
          const cursor = url.searchParams.get('page_token');
          return Response.json({
            code: 0,
            data: {
              products: [{ id }],
              next_page_token: cursor ? '' : 'page+2=',
            },
          });
        }
        assert.equal(url.pathname, '/product/202309/products/' + id);
        return Response.json({
          code: 0,
          data: {
            id,
            title: 'Kemeja TikTok',
            status: 'ACTIVATE',
            main_images: [{ urls: [photo] }],
            skus: [
              {
                id: '3',
                seller_sku: 'WHITE',
                sales_attributes: [{ value_name: 'Putih' }],
                inventory: [{ quantity: 1 }, { quantity: 2 }],
              },
              {
                id: '4',
                seller_sku: 'NAVY',
                sales_attributes: [{ value_name: 'Navy' }],
              },
            ],
          },
        });
      };

      assert.deepEqual(await shopee.listProducts(shop, null), {
        ids: [id],
        nextCursor: '[0,100]',
      });
      assert.deepEqual(await shopee.listProducts(shop, '[0,100]'), {
        ids: [id],
        nextCursor: '[1,0]',
      });
      const shopeeProduct = await shopee.getProduct(shop, id);
      assert.deepEqual(
        shopeeProduct.variants.map(({ name, sku, price, stock }) => [
          name,
          sku,
          price,
          stock,
        ]),
        [
          ['Putih', 'WHITE', '100000', null],
          ['Navy', 'NAVY', null, 0],
        ],
      );
      assert.deepEqual(await tiktok.listProducts(shop, null), {
        ids: [id],
        nextCursor: 'page+2=',
      });
      assert.deepEqual(await tiktok.listProducts(shop, 'page+2='), {
        ids: [id],
        nextCursor: null,
      });
      const tiktokProduct = await tiktok.getProduct(shop, id);
      assert.deepEqual(tiktokProduct.images, [photo]);
      assert.deepEqual(
        tiktokProduct.variants.map(({ name, sku, stock }) => [
          name,
          sku,
          stock,
        ]),
        [
          ['Putih', 'WHITE', 3],
          ['Navy', 'NAVY', null],
        ],
      );
    } finally {
      globalThis.fetch = originalFetch;
      for (const [key, value] of previous) {
        if (value === undefined) Deno.env.delete(key);
        else Deno.env.set(key, value);
      }
    }
  },
);
