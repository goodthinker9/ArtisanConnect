import assert from 'node:assert/strict';
import { PoolClient } from 'pg';

import { env } from '../config/env';
import { wishlistProductIdParamSchema } from '../modules/wishlist/wishlist.schemas';
import {
  addWishlistItem,
  listWishlist,
  removeWishlistItem,
  WishlistServiceDeps,
} from '../modules/wishlist/wishlist.service';
import { AppError } from '../utils/errors';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const PROD_ACTIVE = '33333333-3333-4333-8333-333333333333';
const PROD_DRAFT = '44444444-4444-4444-8444-444444444444';
const PROD_DELETED = '55555555-5555-4555-8555-555555555555';
const PROD_SUSPENDED_ARTISAN = '66666666-6666-4666-8666-666666666666';

interface MockProduct {
  id: string;
  name: string;
  base_price_etb: number;
  status: string;
  artisan_name: string;
  artisan_verification_status: string;
  artisan_is_public_eligible: boolean;
  category_is_active: boolean;
  variant_price_etb: number | null;
  in_stock: boolean;
  image_storage_bucket: string | null;
  image_storage_path: string | null;
  image_alt_text: string | null;
}

interface MockWishlistRow {
  user_id: string;
  product_id: string;
  created_at: string;
}

interface MockState {
  products: Map<string, MockProduct>;
  rows: MockWishlistRow[];
  lastUserId?: string;
}

function createDeps(state: MockState): WishlistServiceDeps {
  const makeClient = (): PoolClient => {
    const query = async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.includes('FROM public.wishlist_items wi')) {
        const userId = String(params[0]);
        const userRows = state.rows
          .filter((r) => r.user_id === userId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));

        const mapped = userRows.map((r) => {
          const p = state.products.get(r.product_id) ?? null;
          return {
            wishlist_product_id: r.product_id,
            saved_at: r.created_at,
            product_id: p ? p.id : null,
            product_name: p ? p.name : null,
            base_price_etb: p ? p.base_price_etb : null,
            product_status: p ? p.status : null,
            artisan_name: p ? p.artisan_name : null,
            artisan_verification_status: p ? p.artisan_verification_status : null,
            artisan_is_public_eligible: p ? p.artisan_is_public_eligible : false,
            category_is_active: p ? p.category_is_active : null,
            variant_price_etb: p ? p.variant_price_etb : null,
            in_stock: p ? p.in_stock : false,
            image_storage_bucket: p ? p.image_storage_bucket : null,
            image_storage_path: p ? p.image_storage_path : null,
            image_alt_text: p ? p.image_alt_text : null,
          };
        });
        return { rows: mapped, rowCount: mapped.length };
      }

      if (normalized.startsWith('SELECT p.id FROM public.products p')) {
        assert.ok(
          normalized.includes('public.is_public_eligible_artisan(p.artisan_profile_id) = TRUE'),
          'addWishlistItem must enforce public.is_public_eligible_artisan'
        );
        const productId = String(params[0]);
        const p = state.products.get(productId);
        const available =
          p &&
          p.status === 'published' &&
          p.artisan_verification_status === 'approved' &&
          p.artisan_is_public_eligible === true &&
          p.category_is_active === true;
        return { rows: available ? [{ id: p.id }] : [], rowCount: available ? 1 : 0 };
      }

      if (normalized.startsWith('INSERT INTO public.wishlist_items')) {
        const [userId, productId] = params as [string, string];
        const exists = state.rows.some(
          (r) => r.user_id === userId && r.product_id === productId
        );
        if (exists) {
          return { rows: [], rowCount: 0 };
        }
        state.rows.push({
          user_id: userId,
          product_id: productId,
          created_at: new Date('2026-12-30T10:00:00.000Z').toISOString(),
        });
        return { rows: [{ product_id: productId }], rowCount: 1 };
      }

      if (normalized.startsWith('DELETE FROM public.wishlist_items')) {
        const [userId, productId] = params as [string, string];
        const idx = state.rows.findIndex(
          (r) => r.user_id === userId && r.product_id === productId
        );
        if (idx === -1) return { rows: [], rowCount: 0 };
        state.rows.splice(idx, 1);
        return { rows: [{ product_id: productId }], rowCount: 1 };
      }

      throw new Error(`Unexpected SQL in mock: ${normalized}`);
    };

    return { query } as unknown as PoolClient;
  };

  return {
    runAsAuthenticated: async (userId, fn) => {
      state.lastUserId = userId;
      return fn(makeClient());
    },
  };
}

function freshState(): MockState {
  const products = new Map<string, MockProduct>([
    [
      PROD_ACTIVE,
      {
        id: PROD_ACTIVE,
        name: 'Handwoven Netela',
        base_price_etb: 1200,
        status: 'published',
        artisan_name: 'Addis Weavers',
        artisan_verification_status: 'approved',
        artisan_is_public_eligible: true,
        category_is_active: true,
        variant_price_etb: 1350,
        in_stock: true,
        image_storage_bucket: 'product-images',
        image_storage_path: 'netela/primary.jpg',
        image_alt_text: 'Netela scarf',
      },
    ],
    [
      PROD_DRAFT,
      {
        id: PROD_DRAFT,
        name: 'Unpublished Draft',
        base_price_etb: 500,
        status: 'draft',
        artisan_name: 'Draft Shop',
        artisan_verification_status: 'approved',
        artisan_is_public_eligible: true,
        category_is_active: true,
        variant_price_etb: null,
        in_stock: true,
        image_storage_bucket: null,
        image_storage_path: null,
        image_alt_text: null,
      },
    ],
    [
      PROD_SUSPENDED_ARTISAN,
      {
        id: PROD_SUSPENDED_ARTISAN,
        name: 'Suspended Artisan Craft',
        base_price_etb: 900,
        status: 'published',
        artisan_name: 'Inactive Shop',
        artisan_verification_status: 'approved',
        artisan_is_public_eligible: false,
        category_is_active: true,
        variant_price_etb: 900,
        in_stock: true,
        image_storage_bucket: null,
        image_storage_path: null,
        image_alt_text: null,
      },
    ],
  ]);

  return { products, rows: [] };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  }

  await test('1. empty wishlist returns empty arrays', async () => {
    const state = freshState();
    const res = await listWishlist(USER_A, createDeps(state));
    assert.deepEqual(res, { items: [], unavailable_product_ids: [], product_ids: [] });
    assert.equal(state.lastUserId, USER_A);
  });

  await test('2. idempotent add stores item once and hydrates product details', async () => {
    const state = freshState();
    const deps = createDeps(state);

    const first = await addWishlistItem(USER_A, PROD_ACTIVE, deps);
    assert.deepEqual(first, { product_id: PROD_ACTIVE, added: true });

    const second = await addWishlistItem(USER_A, PROD_ACTIVE, deps);
    assert.deepEqual(second, { product_id: PROD_ACTIVE, added: false });
    assert.equal(state.rows.length, 1);

    const listed = await listWishlist(USER_A, deps);
    const expectedBase = `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public`;
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0].product_id, PROD_ACTIVE);
    assert.equal(listed.items[0].price_etb, 1350);
    assert.equal(listed.items[0].image_url, `${expectedBase}/product-images/netela/primary.jpg`);
    assert.deepEqual(listed.product_ids, [PROD_ACTIVE]);
    assert.deepEqual(listed.unavailable_product_ids, []);
  });

  await test('3. unpublished/deleted product cannot be added', async () => {
    const state = freshState();
    const deps = createDeps(state);

    await assert.rejects(
      () => addWishlistItem(USER_A, PROD_DRAFT, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND'
    );

    await assert.rejects(
      () => addWishlistItem(USER_A, PROD_DELETED, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND'
    );
  });

  await test('4. unavailable or deleted saved product is returned in unavailable_product_ids', async () => {
    const state = freshState();
    state.rows.push(
      { user_id: USER_A, product_id: PROD_ACTIVE, created_at: '2026-12-30T11:00:00.000Z' },
      { user_id: USER_A, product_id: PROD_DRAFT, created_at: '2026-12-30T10:00:00.000Z' },
      { user_id: USER_A, product_id: PROD_DELETED, created_at: '2026-12-30T09:00:00.000Z' }
    );
    const listed = await listWishlist(USER_A, createDeps(state));
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0].product_id, PROD_ACTIVE);
    assert.deepEqual(listed.unavailable_product_ids, [PROD_DRAFT, PROD_DELETED]);
    assert.deepEqual(listed.product_ids, [PROD_ACTIVE, PROD_DRAFT, PROD_DELETED]);
  });

  await test('5. cross-user ownership isolation on list and remove', async () => {
    const state = freshState();
    const deps = createDeps(state);
    await addWishlistItem(USER_A, PROD_ACTIVE, deps);

    const userBList = await listWishlist(USER_B, deps);
    assert.deepEqual(userBList.items, []);

    const crossRemove = await removeWishlistItem(USER_B, PROD_ACTIVE, deps);
    assert.deepEqual(crossRemove, { removed_product_id: PROD_ACTIVE, removed: false });
    assert.equal(state.rows.length, 1);

    const ownerRemove = await removeWishlistItem(USER_A, PROD_ACTIVE, deps);
    assert.deepEqual(ownerRemove, { removed_product_id: PROD_ACTIVE, removed: true });
    assert.equal(state.rows.length, 0);
  });

  await test('6. invalid UUID rejected by schema', () => {
    assert.equal(wishlistProductIdParamSchema.safeParse({ productId: 'bad-id' }).success, false);
    assert.equal(wishlistProductIdParamSchema.safeParse({ productId: PROD_ACTIVE }).success, true);
  });

  await test('7. suspended/deactivated artisan product cannot be added and is treated as unavailable', async () => {
    const state = freshState();
    const deps = createDeps(state);

    await assert.rejects(
      () => addWishlistItem(USER_A, PROD_SUSPENDED_ARTISAN, deps),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND'
    );

    state.rows.push(
      { user_id: USER_A, product_id: PROD_ACTIVE, created_at: '2026-12-30T11:00:00.000Z' },
      { user_id: USER_A, product_id: PROD_SUSPENDED_ARTISAN, created_at: '2026-12-30T10:00:00.000Z' }
    );

    const listed = await listWishlist(USER_A, deps);
    assert.deepEqual(listed.items.map((i) => i.product_id), [PROD_ACTIVE]);
    assert.deepEqual(listed.unavailable_product_ids, [PROD_SUSPENDED_ARTISAN]);
    assert.deepEqual(listed.product_ids, [PROD_ACTIVE, PROD_SUSPENDED_ARTISAN]);
  });

  console.log(`\nALL ${passed}/${passed} WISHLIST API TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
