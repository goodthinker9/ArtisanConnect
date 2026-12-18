import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import {
  apiRequest,
  createAndSignInSupabaseUser,
  deleteSupabaseUser,
} from './testHelpers';

export async function runPhase2bArtisanProfileTests(
  closePool = false
): Promise<void> {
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

    // 1. Unauthenticated profile creation is rejected
    const unauthCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      body: {
        business_name: 'Test Artisan',
        slug: `test-artisan-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(unauthCreate.status, 401);
    assert.strictEqual(unauthCreate.json.error?.code, 'UNAUTHORIZED');
    pass('Unauthenticated artisan profile creation returns 401 UNAUTHORIZED');

    // Create two customer users
    const customerA = await createAndSignInSupabaseUser(
      `phase2b-cust-a-${suffix}@example.com`,
      'Phase2B Customer A'
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase2b-cust-b-${suffix}@example.com`,
      'Phase2B Customer B'
    );
    createdUserIds.push(customerB.id);

    const customerC = await createAndSignInSupabaseUser(
      `phase2b-cust-c-${suffix}@example.com`,
      'Phase2B Customer C'
    );
    createdUserIds.push(customerC.id);

    const customerD = await createAndSignInSupabaseUser(
      `phase2b-cust-d-${suffix}@example.com`,
      'Phase2B Customer D'
    );
    createdUserIds.push(customerD.id);

    // 2. Missing required fields are rejected
    const missingFields = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { business_name: 'Only Name' },
    });
    assert.strictEqual(missingFields.status, 400);
    assert.strictEqual(missingFields.json.error?.code, 'VALIDATION_ERROR');
    pass('Artisan profile creation validates required fields');

    // 3. Authenticated customer can create a profile
    const createA = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: {
        business_name: 'Shiro Meda Weaving',
        slug: `shiro-meda-${suffix}`,
        craft_specialty: 'Handloom Weaving',
        bio: 'Traditional Ethiopian textiles',
        region: 'Addis Ababa',
        city: 'Gullele',
        profile_image_path: `${customerA.id}/profile.jpg`,
        profile_image_metadata: { width: 400, height: 400 },
        is_accepting_orders: true,
      },
    });
    assert.strictEqual(createA.status, 201);
    const profileAId = createA.json.data.artisan_profile.id as string;
    assert.strictEqual(createA.json.data.artisan_profile.user_id, customerA.id);
    assert.strictEqual(createA.json.data.artisan_profile.business_name, 'Shiro Meda Weaving');
    assert.strictEqual(createA.json.data.artisan_profile.verification_status, 'not_submitted');
    assert.strictEqual(createA.json.data.artisan_profile.is_accepting_orders, true);

    // Creating a profile does not change users.role
    const userAfterCreate = await apiRequest(baseUrl, 'GET', '/api/v1/users/me', {
      token: customerA.accessToken,
    });
    assert.strictEqual(userAfterCreate.status, 200);
    assert.strictEqual(userAfterCreate.json.data.user.role, 'customer');
    pass('Authenticated customer creates profile and remains a customer');

    // 4. Duplicate profile creation is handled safely
    const duplicateA = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: {
        business_name: 'Duplicate Profile',
        slug: `duplicate-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(duplicateA.status, 409);
    assert.strictEqual(duplicateA.json.error?.code, 'ARTISAN_PROFILE_ALREADY_EXISTS');
    pass('Duplicate artisan profile creation returns 409');

    // 5. User can retrieve their own profile
    const getA = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me', {
      token: customerA.accessToken,
    });
    assert.strictEqual(getA.status, 200);
    assert.strictEqual(getA.json.data.artisan_profile.id, profileAId);
    assert.strictEqual(getA.json.data.artisan_profile.slug, `shiro-meda-${suffix}`);
    pass('User retrieves own artisan profile');

    // 6. User without a profile receives the expected response
    const getNoProfile = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me', {
      token: customerC.accessToken,
    });
    assert.strictEqual(getNoProfile.status, 404);
    assert.strictEqual(getNoProfile.json.error?.code, 'ARTISAN_PROFILE_NOT_FOUND');
    pass('User without profile receives 404 ARTISAN_PROFILE_NOT_FOUND');

    // 7. User can update permitted fields
    const patchA = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: {
        business_name: 'Shiro Meda Weaving Updated',
        bio: null,
        city: 'Yeka',
        is_accepting_orders: false,
        profile_image_metadata: { width: 800 },
      },
    });
    assert.strictEqual(patchA.status, 200);
    assert.strictEqual(patchA.json.data.artisan_profile.business_name, 'Shiro Meda Weaving Updated');
    assert.strictEqual(patchA.json.data.artisan_profile.bio, null);
    assert.strictEqual(patchA.json.data.artisan_profile.city, 'Yeka');
    assert.strictEqual(patchA.json.data.artisan_profile.is_accepting_orders, false);
    assert.strictEqual(patchA.json.data.artisan_profile.slug, `shiro-meda-${suffix}`);
    assert.strictEqual(patchA.json.data.artisan_profile.region, 'Addis Ababa');
    pass('User updates permitted artisan profile fields and preserves omitted fields');

    // 8. User cannot access another user's profile
    const createB = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerB.accessToken,
      body: {
        business_name: 'Biftu Crafts',
        slug: `biftu-crafts-${suffix}`,
        craft_specialty: 'Pottery',
        region: 'Oromia',
        city: 'Adama',
      },
    });
    assert.strictEqual(createB.status, 201);
    const profileBId = createB.json.data.artisan_profile.id as string;
    assert.notStrictEqual(profileBId, profileAId);

    const getB = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me', {
      token: customerB.accessToken,
    });
    assert.strictEqual(getB.status, 200);
    assert.strictEqual(getB.json.data.artisan_profile.id, profileBId);
    assert.notStrictEqual(getB.json.data.artisan_profile.id, profileAId);

    const patchB = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerB.accessToken,
      body: { city: 'Bishoftu' },
    });
    assert.strictEqual(patchB.status, 200);
    assert.strictEqual(patchB.json.data.artisan_profile.city, 'Bishoftu');

    const getAAfterB = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me', {
      token: customerA.accessToken,
    });
    assert.strictEqual(getAAfterB.status, 200);
    assert.strictEqual(getAAfterB.json.data.artisan_profile.city, 'Yeka');
    pass('Cross-user artisan profile access and updates are isolated');

    // 9. User cannot change verification fields
    const protectedVerification = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { verification_status: 'approved' },
    });
    assert.strictEqual(protectedVerification.status, 403);
    assert.strictEqual(protectedVerification.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');

    const protectedVerifiedAt = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { verified_at: new Date().toISOString() },
    });
    assert.strictEqual(protectedVerifiedAt.status, 403);
    assert.strictEqual(protectedVerifiedAt.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');

    const protectedVerifiedBy = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { verified_by: customerA.id },
    });
    assert.strictEqual(protectedVerifiedBy.status, 403);
    assert.strictEqual(protectedVerifiedBy.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');

    const protectedUserId = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { user_id: customerB.id },
    });
    assert.strictEqual(protectedUserId.status, 403);
    assert.strictEqual(protectedUserId.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');
    pass('Protected artisan fields cannot be modified');

    // 10. User cannot change account role through this API
    const roleInCreate = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerC.accessToken,
      body: {
        business_name: 'Role Test',
        slug: `role-test-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
        role: 'admin',
      },
    });
    assert.strictEqual(roleInCreate.status, 400);
    assert.strictEqual(roleInCreate.json.error?.code, 'VALIDATION_ERROR');

    const roleInPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { role: 'artisan' },
    });
    assert.strictEqual(roleInPatch.status, 400);
    assert.strictEqual(roleInPatch.json.error?.code, 'VALIDATION_ERROR');

    const userStillCustomer = await apiRequest(baseUrl, 'GET', '/api/v1/users/me', {
      token: customerA.accessToken,
    });
    assert.strictEqual(userStillCustomer.json.data.user.role, 'customer');
    pass('Account role cannot be changed through artisan profile API');

    // 11. Invalid fields and malformed input are rejected
    const unknownField = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { unsupported_field: true },
    });
    assert.strictEqual(unknownField.status, 400);
    assert.strictEqual(unknownField.json.error?.code, 'VALIDATION_ERROR');

    const badType = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { is_accepting_orders: 'yes' },
    });
    assert.strictEqual(badType.status, 400);
    assert.strictEqual(badType.json.error?.code, 'VALIDATION_ERROR');

    const emptyPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: {},
    });
    assert.strictEqual(emptyPatch.status, 400);
    assert.strictEqual(emptyPatch.json.error?.code, 'VALIDATION_ERROR');

    const malformedRes = await fetch(`${baseUrl}/api/v1/artisans/me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${customerA.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{bad json',
    });
    const malformedJson = (await malformedRes.json()) as Record<string, any>;
    assert.strictEqual(malformedRes.status, 400);
    assert.strictEqual(malformedJson.error?.code, 'INVALID_JSON');
    pass('Invalid, unknown, empty, and malformed artisan profile inputs are rejected');

    // 12. Image path ownership and malformed paths
    const createD = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerD.accessToken,
      body: {
        business_name: 'D Crafts',
        slug: `d-crafts-${suffix}`,
        craft_specialty: 'Pottery',
        region: 'Oromia',
        city: 'Adama',
        profile_image_path: `${customerD.id}/profile.jpg`,
        profile_image_metadata: { width: 640, height: 480 },
      },
    });
    assert.strictEqual(createD.status, 201);
    assert.strictEqual(createD.json.data.artisan_profile.profile_image_path, `${customerD.id}/profile.jpg`);
    assert.strictEqual(createD.json.data.artisan_profile.profile_image_bucket, 'artisan-profiles');
    assert.strictEqual(createD.json.data.artisan_profile.profile_image_metadata.width, 640);
    assert.strictEqual(createD.json.data.artisan_profile.profile_image_metadata.height, 480);

    const ownPathPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerD.accessToken,
      body: { profile_image_path: `${customerD.id}/updated.jpg` },
    });
    assert.strictEqual(ownPathPatch.status, 200);
    assert.strictEqual(ownPathPatch.json.data.artisan_profile.profile_image_path, `${customerD.id}/updated.jpg`);

    const otherPathPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerD.accessToken,
      body: { profile_image_path: `${customerA.id}/stolen.jpg` },
    });
    assert.strictEqual(otherPathPatch.status, 400);
    assert.strictEqual(otherPathPatch.json.error?.code, 'INVALID_PROFILE_IMAGE_PATH');

    const malformedPathPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerD.accessToken,
      body: { profile_image_path: '../etc/passwd' },
    });
    assert.strictEqual(malformedPathPatch.status, 400);
    assert.strictEqual(malformedPathPatch.json.error?.code, 'INVALID_PROFILE_IMAGE_PATH');

    const nullPathPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerD.accessToken,
      body: { profile_image_path: null },
    });
    assert.strictEqual(nullPathPatch.status, 200);
    assert.strictEqual(nullPathPatch.json.data.artisan_profile.profile_image_path, null);
    pass('Profile image path ownership and malformed paths are enforced');

    // 13. Duplicate slug between different users
    const duplicateSlug = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerC.accessToken,
      body: {
        business_name: 'Slug Clash',
        slug: `shiro-meda-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(duplicateSlug.status, 409);
    assert.strictEqual(duplicateSlug.json.error?.code, 'ARTISAN_SLUG_ALREADY_EXISTS');
    pass('Duplicate slug across users returns 409 ARTISAN_SLUG_ALREADY_EXISTS');

    // 14. Protected fields on POST and PATCH
    const protectedFields = [
      'id',
      'user_id',
      'verification_status',
      'verified_at',
      'verified_by',
      'profile_image_bucket',
      'created_at',
      'updated_at',
    ];
    for (const field of protectedFields) {
      const postAttempt = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
        token: customerC.accessToken,
        body: {
          business_name: 'Protected Test',
          slug: `protected-${field}-${suffix}`,
          craft_specialty: 'Weaving',
          region: 'Addis Ababa',
          city: 'Bole',
          [field]: 'x',
        },
      });
      assert.strictEqual(postAttempt.status, 403, `POST protected field ${field}`);
      assert.strictEqual(postAttempt.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');
    }
    for (const field of protectedFields) {
      const patchAttempt = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
        token: customerA.accessToken,
        body: { [field]: 'x' },
      });
      assert.strictEqual(patchAttempt.status, 403, `PATCH protected field ${field}`);
      assert.strictEqual(patchAttempt.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');
    }
    pass('All protected fields rejected on POST and PATCH');

    // 15. Unknown fields still 400
    const unknownPost = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerC.accessToken,
      body: {
        business_name: 'Unknown Test',
        slug: `unknown-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
        totally_unknown: true,
      },
    });
    assert.strictEqual(unknownPost.status, 400);
    assert.strictEqual(unknownPost.json.error?.code, 'VALIDATION_ERROR');
    pass('Unknown fields still return validation errors');

    // 16. PATCH when user has no artisan profile
    const patchNoProfile = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerC.accessToken,
      body: { city: 'Nowhere' },
    });
    assert.strictEqual(patchNoProfile.status, 404);
    assert.strictEqual(patchNoProfile.json.error?.code, 'ARTISAN_PROFILE_NOT_FOUND');
    pass('PATCH without profile returns 404');

    // 17. Null bypass attempts
    const nullBool = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { is_accepting_orders: null },
    });
    assert.strictEqual(nullBool.status, 400);
    assert.strictEqual(nullBool.json.error?.code, 'VALIDATION_ERROR');

    const nullMeta = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { profile_image_metadata: null },
    });
    assert.strictEqual(nullMeta.status, 400);
    assert.strictEqual(nullMeta.json.error?.code, 'VALIDATION_ERROR');
    pass('Null bypass attempts for boolean and metadata are rejected');

    // 18. Metadata structure and dimensions
    const validMeta = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { profile_image_metadata: { width: 10, height: 20 } },
    });
    assert.strictEqual(validMeta.status, 200);
    assert.strictEqual(validMeta.json.data.artisan_profile.profile_image_metadata.width, 10);
    assert.strictEqual(validMeta.json.data.artisan_profile.profile_image_metadata.height, 20);

    const badDim = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { profile_image_metadata: { width: -1 } },
    });
    assert.strictEqual(badDim.status, 400);
    assert.strictEqual(badDim.json.error?.code, 'VALIDATION_ERROR');

    const metaArray = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { profile_image_metadata: [1, 2] },
    });
    assert.strictEqual(metaArray.status, 400);
    assert.strictEqual(metaArray.json.error?.code, 'VALIDATION_ERROR');

    const metaString = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { profile_image_metadata: 'bad' },
    });
    assert.strictEqual(metaString.status, 400);
    assert.strictEqual(metaString.json.error?.code, 'VALIDATION_ERROR');

    const metaUnknown = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { profile_image_metadata: { width: 10, foo: 'bar' } },
    });
    assert.strictEqual(metaUnknown.status, 400);
    assert.strictEqual(metaUnknown.json.error?.code, 'VALIDATION_ERROR');
    pass('Metadata structure and dimensions are validated');

    // 19. Slug format
    const validSlugPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerB.accessToken,
      body: { slug: `valid-slug-${suffix}` },
    });
    // customerB may already have a slug; updating to a new unique slug should succeed
    assert.strictEqual(validSlugPatch.status, 200);
    assert.strictEqual(validSlugPatch.json.data.artisan_profile.slug, `valid-slug-${suffix}`);

    const invalidSlugs = ['UPPER', '-leading', 'trailing-', 'double--hyphen', 'has space'];
    for (const s of invalidSlugs) {
      const r = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
        token: customerA.accessToken,
        body: { slug: s },
      });
      assert.strictEqual(r.status, 400, `slug ${s}`);
      assert.strictEqual(r.json.error?.code, 'VALIDATION_ERROR');
    }
    pass('Slug format is validated');

    // 20. Bio empty string rejected
    const emptyBio = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { bio: '   ' },
    });
    assert.strictEqual(emptyBio.status, 400);
    assert.strictEqual(emptyBio.json.error?.code, 'VALIDATION_ERROR');

    const nullBio = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: { bio: null },
    });
    assert.strictEqual(nullBio.status, 200);
    assert.strictEqual(nullBio.json.data.artisan_profile.bio, null);
    pass('Bio empty string rejected and null preserved');

    // Unauthenticated GET and PATCH are also rejected
    const unauthGet = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me');
    assert.strictEqual(unauthGet.status, 401);
    const unauthPatch = await apiRequest(baseUrl, 'PATCH', '/api/v1/artisans/me', {
      body: { city: 'Nope' },
    });
    assert.strictEqual(unauthPatch.status, 401);
    pass('Unauthenticated artisan profile GET and PATCH are rejected');

    console.log('\nAll Phase 2B Artisan Profile API tests passed cleanly!');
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
  runPhase2bArtisanProfileTests(true).catch((err) => {
    console.error(
      'Phase 2B Artisan Profile API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}