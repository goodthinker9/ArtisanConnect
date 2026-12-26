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

const FORBIDDEN_PUBLIC_KEYS = new Set([
  'user_id',
  'email',
  'phone_number',
  'account_status',
  'role',
  'verification_status',
  'verified_by',
  'verified_at',
  'profile_image_bucket',
  'profile_image_path',
  'profile_image_metadata',
  'bio',
  'created_at',
  'updated_at',
  'storage_bucket',
  'storage_path',
]);

const ALLOWED_PUBLIC_KEYS = new Set([
  'id',
  'business_name',
  'slug',
  'craft_specialty',
  'region',
  'city',
  'profile_image_url',
  'representative_product_image_url',
  'is_accepting_orders',
]);

function assertPublicArtisanShape(artisan: Record<string, unknown>): void {
  for (const key of Object.keys(artisan)) {
    assert.strictEqual(
      FORBIDDEN_PUBLIC_KEYS.has(key),
      false,
      `Forbidden private/internal field "${key}" exposed on public artisan`
    );
    assert.strictEqual(
      ALLOWED_PUBLIC_KEYS.has(key),
      true,
      `Unexpected field "${key}" exposed on public artisan`
    );
  }
  for (const key of ALLOWED_PUBLIC_KEYS) {
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(artisan, key),
      true,
      `Missing expected public field "${key}"`
    );
  }
}

export async function runPhase2cPublicArtisansTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const directClient = createDirectClient();
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    const createArtisan = async (
      label: string,
      opts: {
        role?: string;
        accountStatus?: string;
        verificationStatus?: string;
        isAcceptingOrders?: boolean;
      }
    ) => {
      const u = await createAndSignInSupabaseUser(
        `phase2c-pub-art-${label}-${suffix}@example.com`,
        `Artisan ${label}`
      );
      createdUserIds.push(u.id);
      const profRes = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
        token: u.accessToken,
        body: {
          business_name: `PubArtisan ${label} ${suffix}`,
          slug: `pub-art-${label.toLowerCase()}-${suffix}-${crypto.randomBytes(2).toString('hex')}`,
          craft_specialty: 'Handloom Weaving',
          bio: `Private bio for ${label}`,
          region: 'Addis Ababa',
          city: 'Gullele',
          profile_image_path: null,
          is_accepting_orders: opts.isAcceptingOrders ?? true,
        },
      });
      assert.strictEqual(profRes.status, 201, JSON.stringify(profRes.json));
      const profileId = profRes.json.data.artisan_profile.id as string;

      await directClient.query(
        `UPDATE public.users SET role = $2, account_status = $3 WHERE id = $1`,
        [u.id, opts.role ?? 'artisan', opts.accountStatus ?? 'active']
      );
      await directClient.query(
        `UPDATE public.artisan_profiles
         SET verification_status = $2,
             verified_at = CASE WHEN $2 = 'approved' THEN timezone('utc', now()) ELSE NULL END
         WHERE id = $1`,
        [profileId, opts.verificationStatus ?? 'approved']
      );

      return { user: u, profileId };
    };

    const approvedWithImage = await createArtisan('Alpha', {});
    await directClient.query(
      `UPDATE public.artisan_profiles SET profile_image_path = $2 WHERE id = $1`,
      [approvedWithImage.profileId, `${approvedWithImage.user.id}/avatar.jpg`]
    );

    const approvedNoImage = await createArtisan('Beta', {
      isAcceptingOrders: false,
    });

    const approvedThird = await createArtisan('Gamma', {});

    const pendingArtisan = await createArtisan('Pending', {
      verificationStatus: 'pending',
    });
    const rejectedArtisan = await createArtisan('Rejected', {
      verificationStatus: 'rejected',
    });
    const suspendedArtisan = await createArtisan('Suspended', {
      verificationStatus: 'suspended',
    });
    const notSubmittedArtisan = await createArtisan('NotSubmitted', {
      verificationStatus: 'not_submitted',
    });
    const suspendedOwner = await createArtisan('SuspendedOwner', {
      accountStatus: 'suspended',
    });
    const deactivatedOwner = await createArtisan('DeactivatedOwner', {
      accountStatus: 'deactivated',
    });
    const invalidRole = await createArtisan('CustomerRole', {
      role: 'customer',
    });

    const eligibleIds = new Set([
      approvedWithImage.profileId,
      approvedNoImage.profileId,
      approvedThird.profileId,
    ]);
    const excludedIds = new Set([
      pendingArtisan.profileId,
      rejectedArtisan.profileId,
      suspendedArtisan.profileId,
      notSubmittedArtisan.profileId,
      suspendedOwner.profileId,
      deactivatedOwner.profileId,
      invalidRole.profileId,
    ]);

    // 6. Anonymous request works without authentication
    const unauthRes = await apiRequest(baseUrl, 'GET', '/api/v1/artisans?limit=50');
    assert.strictEqual(unauthRes.status, 200, JSON.stringify(unauthRes.json));
    assert.ok(Array.isArray(unauthRes.json.data.artisans));
    pass('Anonymous request succeeds without authentication');

    // Collect all pages (limit 50) to check inclusion/exclusion and ordering
    const allArtisans: any[] = [];
    let page = 1;
    let total = 0;
    let totalPages = 0;
    do {
      const res = await apiRequest(baseUrl, 'GET', `/api/v1/artisans?page=${page}&limit=50`);
      assert.strictEqual(res.status, 200, JSON.stringify(res.json));
      const data = res.json.data;
      total = data.pagination.total;
      totalPages = data.pagination.total_pages;
      allArtisans.push(...data.artisans);
      page += 1;
    } while (page <= totalPages);

    assert.strictEqual(allArtisans.length, total, 'Collected artisans must equal total');

    const byId = new Map(allArtisans.map((a) => [a.id, a]));

    // 1. Approved and active artisans are returned
    for (const id of eligibleIds) {
      assert.ok(byId.has(id), `Expected eligible artisan ${id} to be returned`);
    }
    pass('Approved and active artisans are returned');

    // 2. Pending, rejected, suspended, not_submitted excluded
    for (const id of [
      pendingArtisan.profileId,
      rejectedArtisan.profileId,
      suspendedArtisan.profileId,
      notSubmittedArtisan.profileId,
    ]) {
      assert.strictEqual(byId.has(id), false, `Ineligible profile ${id} must be excluded`);
    }
    pass('Pending, rejected, suspended, and not-submitted profiles are excluded');

    // 3. Inactive/deactivated owners excluded
    assert.strictEqual(byId.has(suspendedOwner.profileId), false);
    assert.strictEqual(byId.has(deactivatedOwner.profileId), false);
    pass('Inactive and deactivated owners are excluded');

    // 4. Invalid roles excluded
    assert.strictEqual(byId.has(invalidRole.profileId), false);
    pass('Invalid roles are excluded');

    // 5. Artisans without published products are included (no products created in this test)
    const noProductsRes = await directClient.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM public.products WHERE artisan_profile_id = ANY($1::uuid[])`,
      [[...eligibleIds]]
    );
    assert.strictEqual(Number(noProductsRes.rows[0].count), 0);
    for (const id of eligibleIds) {
      assert.ok(byId.has(id), 'Artisan without products must be included');
    }
    pass('Artisans without published products are included');

    // 7. Pagination and total counts are correct
    const page1Res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans?page=1&limit=1');
    assert.strictEqual(page1Res.status, 200);
    assert.strictEqual(page1Res.json.data.pagination.page, 1);
    assert.strictEqual(page1Res.json.data.pagination.limit, 1);
    assert.strictEqual(page1Res.json.data.pagination.total, total);
    assert.strictEqual(
      page1Res.json.data.pagination.total_pages,
      total === 0 ? 0 : Math.ceil(total / 1)
    );
    assert.strictEqual(page1Res.json.data.artisans.length, Math.min(1, total));

    const page2Res = await apiRequest(baseUrl, 'GET', '/api/v1/artisans?page=2&limit=1');
    assert.strictEqual(page2Res.status, 200);
    assert.strictEqual(page2Res.json.data.pagination.page, 2);
    if (total > 1) {
      assert.strictEqual(page2Res.json.data.artisans.length, 1);
      assert.notStrictEqual(
        page2Res.json.data.artisans[0].id,
        page1Res.json.data.artisans[0].id
      );
    }

    const defaultsRes = await apiRequest(baseUrl, 'GET', '/api/v1/artisans');
    assert.strictEqual(defaultsRes.status, 200);
    assert.strictEqual(defaultsRes.json.data.pagination.page, 1);
    assert.strictEqual(defaultsRes.json.data.pagination.limit, 20);

    for (const badQuery of ['?page=0', '?limit=0', '?limit=51', '?page=abc', '?limit=abc']) {
      const badRes = await apiRequest(baseUrl, 'GET', `/api/v1/artisans${badQuery}`);
      assert.strictEqual(badRes.status, 400, `Expected 400 for query ${badQuery}`);
    }
    pass('Pagination, defaults, total counts, and validation are correct');

    // 8. Private fields are not exposed
    for (const artisan of allArtisans) {
      assertPublicArtisanShape(artisan);
    }
    pass('Private fields are not exposed');

    // 9. Profile image URLs work, including null images
    const withImage = byId.get(approvedWithImage.profileId);
    assert.strictEqual(
      withImage.profile_image_url,
      `${env.SUPABASE_URL}/storage/v1/object/public/artisan-profiles/${approvedWithImage.user.id}/avatar.jpg`
    );
    const withoutImage = byId.get(approvedNoImage.profileId);
    assert.strictEqual(withoutImage.profile_image_url, null);
    assert.strictEqual(withoutImage.is_accepting_orders, false);
    pass('Profile image URLs and null images are correct');

    // 10. Deterministic ordering: business_name ASC, id ASC
    for (let i = 1; i < allArtisans.length; i += 1) {
      const prev = allArtisans[i - 1];
      const curr = allArtisans[i];
      const nameCmp = prev.business_name.localeCompare(curr.business_name);
      assert.ok(
        nameCmp < 0 || (nameCmp === 0 && prev.id < curr.id),
        `Ordering violated between ${prev.business_name} and ${curr.business_name}`
      );
    }
    const repeatRes = await apiRequest(baseUrl, 'GET', '/api/v1/artisans?limit=50');
    assert.deepStrictEqual(
      repeatRes.json.data.artisans.map((a: any) => a.id),
      allArtisans.slice(0, 50).map((a) => a.id)
    );
    pass('Results have deterministic ordering');

    console.log('\nAll Phase 2C Public Artisans API tests passed cleanly!');
  } finally {
    for (const userId of createdUserIds) {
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
  runPhase2cPublicArtisansTests(true).catch((err) => {
    console.error(
      'Phase 2C Public Artisans API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
