import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import { env } from '../config/env';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

function buildProductImageMultipart(
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer }
): { body: Buffer; contentType: string } {
  const boundary = `----ArtisanConnectProductImg${crypto.randomBytes(8).toString('hex')}`;
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`
      )
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`
    )
  );
  parts.push(file.data);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return {
    body: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function uploadProductImage(
  baseUrl: string,
  token: string,
  productId: string,
  file: { name: string; type: string; data: Buffer },
  fields: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, any> }> {
  const { body, contentType } = buildProductImageMultipart(fields, file);
  const resp = await fetch(`${baseUrl}/api/v1/artisans/me/products/${productId}/images`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
    },
    body: body as unknown as BodyInit,
  });
  const json = (await resp.json()) as Record<string, any>;
  return { status: resp.status, json };
}

export async function runPhase2cArtisanProductsTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const directClient = createDirectClient();
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  const tinyJpeg = Buffer.from('ffd8ffe000104a46494600010101004800480000ffd9', 'hex');
  const tinyPng = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c6360000000020001e221bc330000000049454e44ae426082',
    'hex'
  );
  const tinyWebp = Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x1a, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from('VP8 ', 'ascii'),
    Buffer.from([0x0e, 0x00, 0x00, 0x00, 0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x01, 0x00, 0x01, 0x00]),
  ]);

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    const categoryRes = await directClient.query<{ id: string }>(
      `SELECT id FROM public.categories WHERE is_active = TRUE ORDER BY display_order, name LIMIT 1`
    );
    let categoryId = categoryRes.rows[0]?.id;
    if (!categoryId) {
      const insertCat = await directClient.query<{ id: string }>(
        `INSERT INTO public.categories (name, slug, is_active, display_order)
         VALUES ($1, $2, TRUE, 0) RETURNING id`,
        [`Test Category ${suffix}`, `test-category-${suffix}`]
      );
      categoryId = insertCat.rows[0].id;
    }

    const makeApprovedArtisan = async (email: string, name: string) => {
      const user = await createAndSignInSupabaseUser(email, name);
      createdUserIds.push(user.id);
      const profileRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
        token: user.accessToken,
        body: {
          business_name: `Shop ${suffix}`,
          slug: `shop-${suffix}-${crypto.randomBytes(3).toString('hex')}`,
          craft_specialty: 'Weaving',
          region: 'Addis Ababa',
          city: 'Bole',
        },
      });
      assert.strictEqual(profileRes.status, 201);
      await directClient.query(
        `UPDATE public.users SET role = 'artisan' WHERE id = $1`,
        [user.id]
      );
      await directClient.query(
        `UPDATE public.artisan_profiles SET verification_status = 'approved', verified_at = now() WHERE user_id = $1`,
        [user.id]
      );
      return user;
    };

    // 1. Unauthenticated access
    const unauth = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products');
    assert.strictEqual(unauth.status, 401);
    pass('Unauthenticated product list returns 401');

    const customer = await createAndSignInSupabaseUser(
      `phase2c-cust-${suffix}@example.com`,
      'Phase2C Customer'
    );
    createdUserIds.push(customer.id);

    // 2. Customer access rejection
    const customerList = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products', {
      token: customer.accessToken,
    });
    assert.strictEqual(customerList.status, 403);
    pass('Customer product access returns 403');

    // 3. Unapproved artisan rejection
    const unapproved = await createAndSignInSupabaseUser(
      `phase2c-unapproved-${suffix}@example.com`,
      'Unapproved Artisan'
    );
    createdUserIds.push(unapproved.id);
    await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: unapproved.accessToken,
      body: {
        business_name: `Unapproved ${suffix}`,
        slug: `unapproved-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    const unapprovedCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: unapproved.accessToken,
      body: {
        category_id: categoryId,
        name: 'Unapproved Product',
        description: 'Desc',
        base_price_etb: 100,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(unapprovedCreate.status, 403);
    pass('Unapproved artisan product creation returns 403');

    // 4. Suspended account rejection
    const suspended = await createAndSignInSupabaseUser(
      `phase2c-suspended-${suffix}@example.com`,
      'Suspended Artisan'
    );
    createdUserIds.push(suspended.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspended.id]
    );
    const suspendedList = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products', {
      token: suspended.accessToken,
    });
    assert.strictEqual(suspendedList.status, 403);
    pass('Suspended account product access returns 403');

    const artisanA = await makeApprovedArtisan(
      `phase2c-a-${suffix}@example.com`,
      'Artisan A'
    );
    const artisanB = await makeApprovedArtisan(
      `phase2c-b-${suffix}@example.com`,
      'Artisan B'
    );

    // 5. Approved artisan product creation
    const createA = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Handwoven Scarf ${suffix}`,
        description: 'A handwoven scarf',
        base_price_etb: 250.5,
        materials: ['cotton'],
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(createA.status, 201);
    const productAId = createA.json.data.product.id as string;
    assert.strictEqual(createA.json.data.product.status, 'draft');
    assert.strictEqual(createA.json.data.product.default_variant.price_etb, 250.5);
    assert.strictEqual(createA.json.data.product.default_variant.is_default, true);
    pass('Approved artisan creates draft product with Standard variant');

    const slugSeed = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Slug Seed ${suffix}`,
        slug: `conflict-slug-${suffix}`,
        description: 'Slug seed',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(slugSeed.status, 201);

    const duplicateSlugCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Slug Duplicate ${suffix}`,
        slug: `conflict-slug-${suffix}`,
        description: 'Slug duplicate',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(duplicateSlugCreate.status, 409);
    assert.strictEqual(duplicateSlugCreate.json.error.code, 'SLUG_CONFLICT');
    pass('Explicit slug conflict returns 409 on create');

    const duplicateSlugUpdate = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { slug: `conflict-slug-${suffix}` },
    });
    assert.strictEqual(duplicateSlugUpdate.status, 409);
    assert.strictEqual(duplicateSlugUpdate.json.error.code, 'SLUG_CONFLICT');
    pass('Explicit slug conflict returns 409 on update');

    // 6. Invalid category
    const invalidCategory = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: '00000000-0000-0000-0000-000000000000',
        name: 'Bad Category Product',
        description: 'Desc',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(invalidCategory.status, 400);
    pass('Invalid category returns 400');

    // 7. Invalid price
    const invalidPrice = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: 'Bad Price Product',
        description: 'Desc',
        base_price_etb: -5,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(invalidPrice.status, 400);
    pass('Invalid price returns 400');

    // 8. Invalid required fields
    const missingFields = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: 'X',
      },
    });
    assert.strictEqual(missingFields.status, 400);
    pass('Missing required fields returns 400');

    // 9. Protected field injection
    const protectedAttempt = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: 'Protected Product',
        description: 'Desc',
        base_price_etb: 10,
        origin_region: 'Addis Ababa',
        status: 'published',
      },
    });
    assert.strictEqual(protectedAttempt.status, 403);
    pass('Protected field injection returns 403');

    // 10. Cross-artisan access
    const crossGet = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanB.accessToken,
    });
    assert.strictEqual(crossGet.status, 404);
    pass('Artisan B cannot get Artisan A product');

    const crossPatch = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanB.accessToken,
      body: { description: 'Hacked' },
    });
    assert.strictEqual(crossPatch.status, 404);
    pass('Artisan B cannot update Artisan A product');

    const crossSubmit = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanB.accessToken,
    });
    assert.strictEqual(crossSubmit.status, 404);
    pass('Artisan B cannot submit Artisan A product');

    // 11. Draft editing
    const draftEdit = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { description: 'Updated description', base_price_etb: 300 },
    });
    assert.strictEqual(draftEdit.status, 200);
    assert.strictEqual(draftEdit.json.data.product.description, 'Updated description');
    assert.strictEqual(draftEdit.json.data.product.base_price_etb, 300);
    assert.strictEqual(draftEdit.json.data.product.default_variant.price_etb, 300);
    assert.deepStrictEqual(draftEdit.json.data.product.images, []);
    pass('Draft editing updates default variant price and returns images: []');

    // 11b. Products without images remain readable in list and detail, but cannot be submitted
    const listBeforeImage = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products?page=1&limit=20', {
      token: artisanA.accessToken,
    });
    assert.strictEqual(listBeforeImage.status, 200);
    const listedWithoutImage = (listBeforeImage.json.data.products as any[]).find(
      (p) => p.id === productAId
    );
    assert.ok(listedWithoutImage);
    assert.deepStrictEqual(listedWithoutImage.images, []);

    const submitNoImage = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/artisans/me/products/${productAId}/submit`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(submitNoImage.status, 400);
    assert.strictEqual(submitNoImage.json.error.code, 'PRODUCT_IMAGE_REQUIRED');
    pass('Draft submission without an image returns 400 PRODUCT_IMAGE_REQUIRED');

    // 11c. Image upload validation: invalid MIME, spoofed content, MIME mismatch, > 5 MB
    const invalidMime = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'doc.pdf',
      type: 'application/pdf',
      data: Buffer.from('%PDF-1.4\n%%EOF', 'utf8'),
    });
    assert.strictEqual(invalidMime.status, 400);
    assert.strictEqual(invalidMime.json.error.code, 'UNSUPPORTED_MEDIA_TYPE');

    const spoofedBytes = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'fake.png',
      type: 'image/png',
      data: Buffer.from('not really a png', 'utf8'),
    });
    assert.strictEqual(spoofedBytes.status, 400);
    assert.strictEqual(spoofedBytes.json.error.code, 'UNSUPPORTED_MEDIA_TYPE');

    const mimeMismatch = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'wrong.jpg',
      type: 'image/jpeg',
      data: tinyPng,
    });
    assert.strictEqual(mimeMismatch.status, 400);
    assert.strictEqual(mimeMismatch.json.error.code, 'MIME_TYPE_MISMATCH');

    const oversizedJpeg = Buffer.concat([tinyJpeg, Buffer.alloc(5 * 1024 * 1024 + 10, 0)]);
    const tooLarge = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'huge.jpg',
      type: 'image/jpeg',
      data: oversizedJpeg,
    });
    assert.strictEqual(tooLarge.status, 400);
    assert.strictEqual(tooLarge.json.error.code, 'FILE_TOO_LARGE');
    pass('Product image upload rejects invalid MIME, spoofed content, mismatch, and >5MB files');

    // 11d. Successful JPEG, PNG, and WebP uploads + first image primary + default alt_text
    const uploadJpeg = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'scarf-front.jpg',
      type: 'image/jpeg',
      data: tinyJpeg,
    });
    assert.strictEqual(uploadJpeg.status, 201, JSON.stringify(uploadJpeg.json));
    const img1 = uploadJpeg.json.data.image;
    assert.strictEqual(img1.is_primary, true);
    assert.strictEqual(img1.alt_text, `Handwoven Scarf ${suffix}`);
    assert.strictEqual(img1.mime_type, 'image/jpeg');
    assert.strictEqual(img1.storage_path, undefined);
    assert.ok(String(img1.image_url).includes('/storage/v1/object/public/product-images/'));

    const uploadPng = await uploadProductImage(
      baseUrl,
      artisanA.accessToken,
      productAId,
      { name: 'scarf-detail.png', type: 'image/png', data: tinyPng },
      { alt_text: 'Detailed border weave' }
    );
    assert.strictEqual(uploadPng.status, 201, JSON.stringify(uploadPng.json));
    const img2 = uploadPng.json.data.image;
    assert.strictEqual(img2.is_primary, false);
    assert.strictEqual(img2.alt_text, 'Detailed border weave');

    const uploadWebp = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'scarf-side.webp',
      type: 'image/webp',
      data: tinyWebp,
    });
    assert.strictEqual(uploadWebp.status, 201, JSON.stringify(uploadWebp.json));
    const img3 = uploadWebp.json.data.image;
    assert.strictEqual(img3.is_primary, false);
    assert.strictEqual(uploadWebp.json.data.images.length, 3);
    pass('JPEG, PNG, and WebP uploads succeed with first image auto-marked primary');

    // 11e. Cross-artisan image ownership checks
    const crossUpload = await uploadProductImage(baseUrl, artisanB.accessToken, productAId, {
      name: 'intrude.jpg',
      type: 'image/jpeg',
      data: tinyJpeg,
    });
    assert.strictEqual(crossUpload.status, 404);

    const crossPrimary = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${productAId}/images/${img2.id}/primary`,
      { token: artisanB.accessToken }
    );
    assert.strictEqual(crossPrimary.status, 404);

    const crossDelete = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/artisans/me/products/${productAId}/images/${img2.id}`,
      { token: artisanB.accessToken }
    );
    assert.strictEqual(crossDelete.status, 404);
    pass('Artisan B cannot upload, switch primary, or delete Artisan A product images');

    // 11f. Switch primary image and delete non-primary & primary images
    const switchPrimary = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${productAId}/images/${img2.id}/primary`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(switchPrimary.status, 200, JSON.stringify(switchPrimary.json));
    assert.strictEqual(switchPrimary.json.data.image.is_primary, true);
    assert.strictEqual(
      (switchPrimary.json.data.images as any[]).filter((i) => i.is_primary).length,
      1
    );

    const deleteNonPrimary = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/artisans/me/products/${productAId}/images/${img3.id}`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(deleteNonPrimary.status, 200);
    assert.strictEqual(deleteNonPrimary.json.data.images.length, 2);
    assert.strictEqual(
      (deleteNonPrimary.json.data.images as any[]).find((i) => i.id === img2.id)?.is_primary,
      true
    );

    const deletePrimary = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/artisans/me/products/${productAId}/images/${img2.id}`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(deletePrimary.status, 200);
    assert.strictEqual(deletePrimary.json.data.promoted_primary_image_id, img1.id);
    assert.strictEqual(deletePrimary.json.data.images.length, 1);
    assert.strictEqual(deletePrimary.json.data.images[0].is_primary, true);
    pass('Primary switching, non-primary deletion, and primary auto-promotion work');

    // 11g. Storage cleanup when DB metadata insertion fails
    {
      const originalConnect = pool.connect.bind(pool);
      const originalFetch = globalThis.fetch;
      const originalConsoleError = console.error;
      const patchedClients = new Map<any, any>();
      let deletedStorageOnFailure = false;
      console.error = () => {};

      pool.connect = (async () => {
        const client = await originalConnect();
        if (!patchedClients.has(client)) {
          const originalQuery = client.query.bind(client);
          patchedClients.set(client, originalQuery);
          client.query = (async (sql: any, params?: any) => {
            if (typeof sql === 'string' && sql.includes('INSERT INTO public.product_images')) {
              throw new Error('simulated product image metadata insert failure');
            }
            return originalQuery(sql, params);
          }) as any;
        }
        return client;
      }) as any;

      globalThis.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input?.url ?? '';
        if (
          url.includes('/storage/v1/object/product-images/') &&
          init?.method === 'DELETE'
        ) {
          deletedStorageOnFailure = true;
        }
        return originalFetch(input, init);
      }) as typeof fetch;

      try {
        const failRes = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
          name: 'rollback.jpg',
          type: 'image/jpeg',
          data: tinyJpeg,
        });
        assert.strictEqual(failRes.status, 500);
        assert.strictEqual(deletedStorageOnFailure, true);
      } finally {
        for (const [client, originalQuery] of patchedClients.entries()) {
          client.query = originalQuery;
        }
        pool.connect = originalConnect as any;
        globalThis.fetch = originalFetch;
        console.error = originalConsoleError;
      }
      pass('Storage object is cleaned up when image metadata insertion fails');
    }

    // 11h. Max image count (8) and concurrent upload locking / primary uniqueness
    const capProductRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Cap Product ${suffix}`,
        description: 'Testing max images and concurrency',
        base_price_etb: 99,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(capProductRes.status, 201);
    const capProductId = capProductRes.json.data.product.id as string;

    const [concFirstA, concFirstB] = await Promise.all([
      uploadProductImage(baseUrl, artisanA.accessToken, capProductId, {
        name: 'conc-1.jpg',
        type: 'image/jpeg',
        data: tinyJpeg,
      }),
      uploadProductImage(baseUrl, artisanA.accessToken, capProductId, {
        name: 'conc-2.png',
        type: 'image/png',
        data: tinyPng,
      }),
    ]);
    assert.strictEqual(concFirstA.status, 201);
    assert.strictEqual(concFirstB.status, 201);

    const afterConcFirst = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/artisans/me/products/${capProductId}`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(afterConcFirst.status, 200);
    assert.strictEqual(afterConcFirst.json.data.product.images.length, 2);
    assert.strictEqual(
      (afterConcFirst.json.data.product.images as any[]).filter((i) => i.is_primary).length,
      1
    );

    for (let i = 3; i <= 7; i += 1) {
      const up = await uploadProductImage(baseUrl, artisanA.accessToken, capProductId, {
        name: `cap-${i}.jpg`,
        type: 'image/jpeg',
        data: tinyJpeg,
      });
      assert.strictEqual(up.status, 201, JSON.stringify(up.json));
    }

    const [limitA, limitB] = await Promise.all([
      uploadProductImage(baseUrl, artisanA.accessToken, capProductId, {
        name: 'cap-8a.jpg',
        type: 'image/jpeg',
        data: tinyJpeg,
      }),
      uploadProductImage(baseUrl, artisanA.accessToken, capProductId, {
        name: 'cap-8b.jpg',
        type: 'image/jpeg',
        data: tinyJpeg,
      }),
    ]);
    assert.deepStrictEqual([limitA.status, limitB.status].sort(), [201, 409]);

    const ninthUpload = await uploadProductImage(baseUrl, artisanA.accessToken, capProductId, {
      name: 'cap-9.jpg',
      type: 'image/jpeg',
      data: tinyJpeg,
    });
    assert.strictEqual(ninthUpload.status, 409);
    assert.strictEqual(ninthUpload.json.error.code, 'MAX_PRODUCT_IMAGES_REACHED');
    pass('Max 8 images and concurrent upload primary/count constraints hold');

    // 12. Submission requires stock >= 1 when image is already uploaded
    assert.strictEqual(createA.json.data.product.default_variant.stock_quantity, 0);
    const submitZeroStock = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/artisans/me/products/${productAId}/submit`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(submitZeroStock.status, 400, JSON.stringify(submitZeroStock.json));
    assert.strictEqual(submitZeroStock.json.error.code, 'PRODUCT_STOCK_REQUIRED');
    pass('Submission with zero stock is rejected with 400 PRODUCT_STOCK_REQUIRED');

    // Update draft stock to 4 and submit -> succeeds with status pending
    const draftStockEdit = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${productAId}`,
      { token: artisanA.accessToken, body: { stock_quantity: 4 } }
    );
    assert.strictEqual(draftStockEdit.status, 200, JSON.stringify(draftStockEdit.json));
    assert.strictEqual(draftStockEdit.json.data.product.default_variant.stock_quantity, 4);

    // 12b. Submit for review (now succeeds with uploaded image and stock >= 1)
    const submitA = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(submitA.status, 200, JSON.stringify(submitA.json));
    assert.strictEqual(submitA.json.data.product.status, 'pending');
    assert.strictEqual(submitA.json.data.product.images.length, 1);
    assert.strictEqual(submitA.json.data.product.default_variant.stock_quantity, 4);
    pass('Draft with image and stock >= 1 submits to pending');

    // Non-editable image mutations on pending product
    const pendingUpload = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'pending.jpg',
      type: 'image/jpeg',
      data: tinyJpeg,
    });
    assert.strictEqual(pendingUpload.status, 409);
    assert.strictEqual(pendingUpload.json.error.code, 'PRODUCT_NOT_EDITABLE');
    const pendingDelete = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/artisans/me/products/${productAId}/images/${img1.id}`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(pendingDelete.status, 409);
    pass('Pending product rejects image upload and deletion');

    // 13. Pending editing rejection (metadata + stock)
    const pendingEdit = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { description: 'Should fail' },
    });
    assert.strictEqual(pendingEdit.status, 409);
    const pendingStockPatch = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${productAId}/stock`,
      { token: artisanA.accessToken, body: { stock_quantity: 9 } }
    );
    assert.strictEqual(pendingStockPatch.status, 409);
    assert.strictEqual(pendingStockPatch.json.error.code, 'PRODUCT_NOT_EDITABLE');
    pass('Pending product editing and stock update return 409');

    // 14. Duplicate submission
    const duplicateSubmit = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(duplicateSubmit.status, 409);
    pass('Duplicate submission returns 409');

    // Rejected product flow
    await directClient.query(
      `UPDATE public.products SET status = 'rejected', rejection_reason = 'Needs fixes' WHERE id = $1`,
      [productAId]
    );
    const rejectedGet = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(rejectedGet.json.data.product.status, 'rejected');

    // 15. Rejected editing (metadata + stock)
    const rejectedEdit = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}`, {
      token: artisanA.accessToken,
      body: { description: 'Fixed description', stock_quantity: 7 },
    });
    assert.strictEqual(rejectedEdit.status, 200);
    assert.strictEqual(rejectedEdit.json.data.product.default_variant.stock_quantity, 7);
    pass('Rejected product metadata and stock can be edited');

    // Resubmission requires an image as well
    const deleteRejectedImg = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/artisans/me/products/${productAId}/images/${img1.id}`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(deleteRejectedImg.status, 200);
    assert.deepStrictEqual(deleteRejectedImg.json.data.images, []);

    const resubmitNoImg = await apiRequest(
      baseUrl,
      'POST',
      `/api/v1/artisans/me/products/${productAId}/submit`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(resubmitNoImg.status, 400);
    assert.strictEqual(resubmitNoImg.json.error.code, 'PRODUCT_IMAGE_REQUIRED');

    const reuploadImg = await uploadProductImage(baseUrl, artisanA.accessToken, productAId, {
      name: 'resubmit.jpg',
      type: 'image/jpeg',
      data: tinyJpeg,
    });
    assert.strictEqual(reuploadImg.status, 201);

    const resubmit = await apiRequest(baseUrl, 'POST', `/api/v1/artisans/me/products/${productAId}/submit`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(resubmit.status, 200);
    assert.strictEqual(resubmit.json.data.product.status, 'pending');
    pass('Rejected product resubmission requires and succeeds with uploaded image');

    // 16. Archiving
    // Create another product for archiving
    const createB = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Archive Product ${suffix}`,
        description: 'Archive me',
        base_price_etb: 50,
        origin_region: 'Addis Ababa',
      },
    });
    assert.strictEqual(createB.status, 201);
    const archiveId = createB.json.data.product.id as string;

    const archiveDraft = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${archiveId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(archiveDraft.status, 200);
    assert.strictEqual(archiveDraft.json.data.product.status, 'archived');
    pass('Draft product can be archived');

    // Invalid archive transition on pending
    const invalidArchive = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${productAId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(invalidArchive.status, 409);
    pass('Pending product cannot be archived');

    // Published can be archived (simulate published)
    await directClient.query(
      `UPDATE public.products SET status = 'published', published_at = now() WHERE id = $1`,
      [archiveId]
    );
    // archiveId already archived; create another
    const createC = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Published Archive ${suffix}`,
        description: 'Publish archive',
        base_price_etb: 75,
        origin_region: 'Addis Ababa',
      },
    });
    const publishedArchiveId = createC.json.data.product.id as string;
    await directClient.query(
      `UPDATE public.products SET status = 'published', published_at = now() WHERE id = $1`,
      [publishedArchiveId]
    );
    const publishedUpload = await uploadProductImage(
      baseUrl,
      artisanA.accessToken,
      publishedArchiveId,
      { name: 'published.jpg', type: 'image/jpeg', data: tinyJpeg }
    );
    assert.strictEqual(publishedUpload.status, 409);
    assert.strictEqual(publishedUpload.json.error.code, 'PRODUCT_NOT_EDITABLE');
    pass('Published product rejects image upload');
    const archivePublished = await apiRequest(baseUrl, 'PATCH', `/api/v1/artisans/me/products/${publishedArchiveId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(archivePublished.status, 200);
    assert.strictEqual(archivePublished.json.data.product.status, 'archived');
    pass('Published product can be archived');

    const archivedUpload = await uploadProductImage(
      baseUrl,
      artisanA.accessToken,
      publishedArchiveId,
      { name: 'archived.jpg', type: 'image/jpeg', data: tinyJpeg }
    );
    assert.strictEqual(archivedUpload.status, 409);
    assert.strictEqual(archivedUpload.json.error.code, 'PRODUCT_NOT_EDITABLE');
    pass('Archived product rejects image upload');

    // 17. Pagination
    const page1 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/products?page=1&limit=1', {
      token: artisanA.accessToken,
    });
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page1.json.data.products.length, 1);
    assert.ok(page1.json.data.pagination.total >= 1);
    pass('Product pagination works');

    // 18. Invalid lifecycle transition: archive already archived
    const archiveAgain = await apiRequest(baseUrl, "PATCH", `/api/v1/artisans/me/products/${publishedArchiveId}/archive`, {
      token: artisanA.accessToken,
    });
    assert.strictEqual(archiveAgain.status, 409);
    pass('Already archived product cannot be archived again');

    // 19. Comprehensive Default Variant Stock Management Tests
    // 19a. Create product with initial stock_quantity = 5
    const createStocked = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Stocked Basket ${suffix}`,
        description: 'Handwoven basket with initial stock',
        base_price_etb: 420,
        origin_region: 'Hawassa',
        stock_quantity: 5,
      },
    });
    assert.strictEqual(createStocked.status, 201, JSON.stringify(createStocked.json));
    const stockedId = createStocked.json.data.product.id as string;
    assert.strictEqual(createStocked.json.data.product.default_variant.stock_quantity, 5);
    assert.strictEqual(createStocked.json.data.product.default_variant.is_default, true);

    // Confirm zero-stock draft creation is allowed explicitly
    const createZeroStock = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
      token: artisanA.accessToken,
      body: {
        category_id: categoryId,
        name: `Zero Draft ${suffix}`,
        description: 'Zero stock draft',
        base_price_etb: 120,
        origin_region: 'Addis Ababa',
        stock_quantity: 0,
      },
    });
    assert.strictEqual(createZeroStock.status, 201);
    assert.strictEqual(createZeroStock.json.data.product.default_variant.stock_quantity, 0);

    // 19b. Reject invalid stock values on create, update, and dedicated stock endpoint
    for (const invalidStock of [-1, 1.5, 1000001, '5', '', null]) {
      const badCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me/products', {
        token: artisanA.accessToken,
        body: {
          category_id: categoryId,
          name: 'Bad Stock Product',
          description: 'Desc',
          base_price_etb: 50,
          origin_region: 'Addis Ababa',
          stock_quantity: invalidStock,
        },
      });
      assert.strictEqual(badCreate.status, 400, `Expected 400 on create for ${String(invalidStock)}`);

      const badPatch = await apiRequest(
        baseUrl,
        'PATCH',
        `/api/v1/artisans/me/products/${stockedId}`,
        {
          token: artisanA.accessToken,
          body: { stock_quantity: invalidStock },
        }
      );
      assert.strictEqual(badPatch.status, 400, `Expected 400 on patch for ${String(invalidStock)}`);

      const badDedicated = await apiRequest(
        baseUrl,
        'PATCH',
        `/api/v1/artisans/me/products/${stockedId}/stock`,
        {
          token: artisanA.accessToken,
          body: { stock_quantity: invalidStock },
        }
      );
      assert.strictEqual(badDedicated.status, 400, `Expected 400 on /stock for ${String(invalidStock)}`);
    }
    pass('Invalid stock values (-1, decimal, >1,000,000, string, blank, null) rejected with 400');

    // 19c. Auth & ownership checks on PATCH /:id/stock
    const unauthStock = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${stockedId}/stock`,
      { body: { stock_quantity: 10 } }
    );
    assert.strictEqual(unauthStock.status, 401);

    const custStock = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${stockedId}/stock`,
      { token: customer.accessToken, body: { stock_quantity: 10 } }
    );
    assert.strictEqual(custStock.status, 403);

    const unapprovedStock = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${stockedId}/stock`,
      { token: unapproved.accessToken, body: { stock_quantity: 10 } }
    );
    assert.strictEqual(unapprovedStock.status, 403);

    const crossStock = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${stockedId}/stock`,
      { token: artisanB.accessToken, body: { stock_quantity: 10 } }
    );
    assert.strictEqual(crossStock.status, 404);
    pass('Dedicated stock endpoint enforces auth, approved role, and ownership');

    // 19d. Dedicated stock update on published product preserves published status & metadata
    await directClient.query(
      `UPDATE public.products SET status = 'published', published_at = now() WHERE id = $1`,
      [stockedId]
    );
    const publishedMetaEditBlocked = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${stockedId}`,
      { token: artisanA.accessToken, body: { base_price_etb: 999, stock_quantity: 12 } }
    );
    assert.strictEqual(publishedMetaEditBlocked.status, 409);

    const restockPublished = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${stockedId}/stock`,
      { token: artisanA.accessToken, body: { stock_quantity: 18 } }
    );
    assert.strictEqual(restockPublished.status, 200, JSON.stringify(restockPublished.json));
    assert.strictEqual(restockPublished.json.data.product.status, 'published');
    assert.strictEqual(restockPublished.json.data.product.base_price_etb, 420);
    assert.strictEqual(restockPublished.json.data.product.default_variant.stock_quantity, 18);
    assert.strictEqual(restockPublished.json.data.variant.stock_quantity, 18);

    const detailAfterRestock = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/artisans/me/products/${stockedId}`,
      { token: artisanA.accessToken }
    );
    assert.strictEqual(detailAfterRestock.status, 200);
    assert.strictEqual(detailAfterRestock.json.data.product.default_variant.stock_quantity, 18);

    const publicAfterRestock = await apiRequest(
      baseUrl,
      'GET',
      `/api/v1/products/${stockedId}`
    );
    assert.strictEqual(publicAfterRestock.status, 200);
    assert.strictEqual(publicAfterRestock.json.data.product.default_variant.stock_quantity, 18);

    // 19e. Verify archived product blocks stock updates
    const archivedStock = await apiRequest(
      baseUrl,
      'PATCH',
      `/api/v1/artisans/me/products/${publishedArchiveId}/stock`,
      { token: artisanA.accessToken, body: { stock_quantity: 10 } }
    );
    assert.strictEqual(archivedStock.status, 409);
    assert.strictEqual(archivedStock.json.error.code, 'PRODUCT_NOT_EDITABLE');

    // 19f. Verify only 1 default variant exists (no duplicates created)
    const variantCountRes = await directClient.query<{ total: number; defaults: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_default = TRUE)::int AS defaults
       FROM public.product_variants
       WHERE product_id = $1`,
      [stockedId]
    );
    assert.strictEqual(variantCountRes.rows[0].total, 1);
    assert.strictEqual(variantCountRes.rows[0].defaults, 1);
    pass('Published restock, detail/public sync, archived block, and single default variant invariant verified');

    console.log('\\nAll Phase 2C Artisan Products API tests passed cleanly!');
  } finally {
    for (const userId of createdUserIds) {
      const storageRows = await directClient
        .query<{ storage_bucket: string; storage_path: string }>(
          `SELECT pi.storage_bucket, pi.storage_path
           FROM public.product_images pi
           JOIN public.products p ON p.id = pi.product_id
           JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
           WHERE ap.user_id = $1`,
          [userId]
        )
        .catch(() => ({ rows: [] as Array<{ storage_bucket: string; storage_path: string }> }));

      for (const obj of storageRows.rows) {
        await fetch(
          `${env.SUPABASE_URL}/storage/v1/object/${obj.storage_bucket}/${obj.storage_path}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
          }
        ).catch(() => {});
      }

      await directClient
        .query(
          `DELETE FROM public.products WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = $1)`,
          [userId]
        )
        .catch(() => {});
      await directClient
        .query('DELETE FROM public.artisan_profiles WHERE user_id = $1', [userId])
        .catch(() => {});
      await deleteSupabaseUser(userId);
    }
    await directClient.end().catch(() => {});
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (closePool) {
      await pool.end().catch(() => {});
    }
  }
}

if (require.main === module) {
  runPhase2cArtisanProductsTests(true).catch((err) => {
    console.error('Phase 2C Artisan Products API test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}