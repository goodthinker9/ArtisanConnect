import assert from 'node:assert/strict';
import { PoolClient } from 'pg';

import { env } from '../config/env';
import { publicArtisanIdParamSchema } from '../modules/artisans/artisans.schemas';
import {
  ArtisansServiceDeps,
  getPublicArtisanById,
} from '../modules/artisans/artisans.service';
import { listPublicProductsQuerySchema } from '../modules/products/products.schemas';
import { AppError } from '../utils/errors';

const ARTISAN_ACTIVE = '11111111-1111-4111-8111-111111111111';
const ARTISAN_SUSPENDED = '22222222-2222-4222-8222-222222222222';
const ARTISAN_MISSING = '33333333-3333-4333-8333-333333333333';

const ALLOWED_PUBLIC_ARTISAN_KEYS = [
  'bio',
  'business_name',
  'city',
  'craft_specialty',
  'id',
  'is_accepting_orders',
  'profile_image_url',
  'published_product_count',
  'region',
  'representative_product_image_url',
  'slug',
  'verified_at',
].sort();

interface MockArtisanRow {
  id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  bio: string | null;
  region: string;
  city: string;
  profile_image_bucket: string;
  profile_image_path: string | null;
  is_accepting_orders: boolean;
  verified_at: string | null;
  published_product_count: string;
  representative_product_image_bucket: string | null;
  representative_product_image_path: string | null;
  eligible: boolean;
}

function createDeps(rows: MockArtisanRow[], onRole?: (role: string) => void): ArtisansServiceDeps {
  return {
    runAsAnonymous: async (fn) => {
      onRole?.('anon');
      const client = {
        query: async (sql: string, params: unknown[] = []) => {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          assert.ok(
            normalized.includes('public.is_public_eligible_artisan(ap.id) = TRUE'),
            'query must enforce public.is_public_eligible_artisan'
          );
          const id = String(params[0]);
          const found = rows.find((r) => r.id === id && r.eligible);
          return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
        },
      } as unknown as PoolClient;
      return fn(client);
    },
  };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  }

  const rows: MockArtisanRow[] = [
    {
      id: ARTISAN_ACTIVE,
      business_name: 'Shiro Meda Looms',
      slug: 'shiro-meda-looms',
      craft_specialty: 'Handloom Weaving',
      bio: 'Traditional Ethiopian cotton weavers.',
      region: 'Addis Ababa',
      city: 'Gullele',
      profile_image_bucket: 'artisan-profiles',
      profile_image_path: 'u1/avatar.jpg',
      is_accepting_orders: true,
      verified_at: '2026-12-01T00:00:00.000Z',
      published_product_count: '5',
      representative_product_image_bucket: 'product-images',
      representative_product_image_path: 'p1/main.jpg',
      eligible: true,
    },
    {
      id: ARTISAN_SUSPENDED,
      business_name: 'Suspended Workshop',
      slug: 'suspended-workshop',
      craft_specialty: 'Pottery',
      bio: null,
      region: 'Oromia',
      city: 'Adama',
      profile_image_bucket: 'artisan-profiles',
      profile_image_path: null,
      is_accepting_orders: false,
      verified_at: null,
      published_product_count: '2',
      representative_product_image_bucket: null,
      representative_product_image_path: null,
      eligible: false,
    },
  ];

  await test('1. returns public-safe storefront detail under anon role with no PII', async () => {
    let roleUsed = '';
    const detail = await getPublicArtisanById(
      ARTISAN_ACTIVE,
      createDeps(rows, (r) => {
        roleUsed = r;
      })
    );
    assert.equal(roleUsed, 'anon');
    assert.deepEqual(Object.keys(detail).sort(), ALLOWED_PUBLIC_ARTISAN_KEYS);
    assert.equal(detail.id, ARTISAN_ACTIVE);
    assert.equal(detail.published_product_count, 5);
    assert.equal(detail.is_accepting_orders, true);

    const base = env.SUPABASE_URL.replace(/\/+$/, '');
    assert.equal(
      detail.profile_image_url,
      `${base}/storage/v1/object/public/artisan-profiles/u1/avatar.jpg`
    );
    assert.equal(
      detail.representative_product_image_url,
      `${base}/storage/v1/object/public/product-images/p1/main.jpg`
    );

    const serialized = JSON.stringify(detail);
    assert.ok(!serialized.includes('user_id'));
    assert.ok(!serialized.includes('verified_by'));
    assert.ok(!serialized.includes('email'));
    assert.ok(!serialized.includes('phone'));
  });

  await test('2. returns 404 ARTISAN_NOT_FOUND for ineligible/suspended or missing artisan', async () => {
    await assert.rejects(
      () => getPublicArtisanById(ARTISAN_SUSPENDED, createDeps(rows)),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 404 &&
        err.code === 'ARTISAN_NOT_FOUND'
    );

    await assert.rejects(
      () => getPublicArtisanById(ARTISAN_MISSING, createDeps(rows)),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 404 &&
        err.code === 'ARTISAN_NOT_FOUND'
    );
  });

  await test('3. validates artisan UUID param schema strictly', () => {
    assert.equal(publicArtisanIdParamSchema.safeParse({ id: 'not-a-uuid' }).success, false);
    assert.equal(publicArtisanIdParamSchema.safeParse({ id: ARTISAN_ACTIVE }).success, true);
    assert.equal(
      publicArtisanIdParamSchema.safeParse({ id: ARTISAN_ACTIVE, extra: true }).success,
      false
    );
  });

  await test('4. validates artisan_profile_id filter on public products query schema', () => {
    const valid = listPublicProductsQuerySchema.safeParse({
      artisan_profile_id: ARTISAN_ACTIVE,
      page: '1',
      limit: '12',
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.artisan_profile_id, ARTISAN_ACTIVE);
    }

    const invalid = listPublicProductsQuerySchema.safeParse({
      artisan_profile_id: 'bad-id',
    });
    assert.equal(invalid.success, false);
  });

  console.log(`\nALL ${passed}/${passed} ARTISAN STOREFRONT API TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
