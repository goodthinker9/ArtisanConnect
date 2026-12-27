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

export async function runPhase5DevicePushTokensTests(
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

    const customerA = await createAndSignInSupabaseUser(
      `phase5-push-custa-${suffix}@example.com`,
      `Push Customer A ${suffix}`
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase5-push-custb-${suffix}@example.com`,
      `Push Customer B ${suffix}`
    );
    createdUserIds.push(customerB.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase5-push-artisan-${suffix}@example.com`,
      `Push Artisan ${suffix}`
    );
    createdUserIds.push(artisanUser.id);
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);

    const suspendedUser = await createAndSignInSupabaseUser(
      `phase5-push-susp-${suffix}@example.com`,
      `Push Suspended ${suffix}`
    );
    createdUserIds.push(suspendedUser.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspendedUser.id]
    );

    const deactivatedUser = await createAndSignInSupabaseUser(
      `phase5-push-deact-${suffix}@example.com`,
      `Push Deactivated ${suffix}`
    );
    createdUserIds.push(deactivatedUser.id);
    await directClient.query(
      `UPDATE public.users SET account_status = 'deactivated' WHERE id = $1`,
      [deactivatedUser.id]
    );

    // Unauthenticated registration
    const unauthRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      body: {
        expoPushToken: 'ExponentPushToken[unauth]',
        platform: 'android',
      },
    });
    assert.strictEqual(unauthRegister.status, 401);
    pass('Unauthenticated registration returns 401');

    // Unauthenticated removal
    const unauthDelete = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/notifications/device-tokens/${crypto.randomUUID()}`
    );
    assert.strictEqual(unauthDelete.status, 401);
    pass('Unauthenticated removal returns 401');

    // Customer registration
    const customerToken = 'ExponentPushToken[customer-' + suffix + ']';
    const custRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: customerToken,
        platform: 'android',
        deviceId: 'device-a',
        appVersion: '1.0.0',
      },
    });
    assert.strictEqual(custRegister.status, 201);
    assert.ok(custRegister.json.data.token.id);
    assert.strictEqual(custRegister.json.data.token.expo_push_token, customerToken);
    assert.strictEqual(custRegister.json.data.token.platform, 'android');
    assert.strictEqual(custRegister.json.data.token.device_id, 'device-a');
    assert.strictEqual(custRegister.json.data.token.app_version, '1.0.0');
    assert.strictEqual(custRegister.json.data.token.is_active, true);
    pass('Customer registration succeeds');

    // Artisan registration
    const artisanToken = 'ExponentPushToken[artisan-' + suffix + ']';
    const artRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: artisanUser.accessToken,
      body: {
        expoPushToken: artisanToken,
        platform: 'ios',
      },
    });
    assert.strictEqual(artRegister.status, 201);
    assert.strictEqual(artRegister.json.data.token.platform, 'ios');
    pass('Artisan registration succeeds');

    // Invalid empty token
    const emptyToken = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: '   ',
        platform: 'android',
      },
    });
    assert.strictEqual(emptyToken.status, 400);
    pass('Empty Expo token is rejected');

    // Invalid token format
    const badToken = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: 'not-an-expo-token',
        platform: 'android',
      },
    });
    assert.strictEqual(badToken.status, 400);
    pass('Invalid Expo token format is rejected');

    // Invalid platform
    const badPlatform = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: 'ExponentPushToken[platform-' + suffix + ']',
        platform: 'windows',
      },
    });
    assert.strictEqual(badPlatform.status, 400);
    pass('Invalid platform is rejected');

    // Invalid device ID
    const badDeviceId = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: 'ExponentPushToken[device-' + suffix + ']',
        platform: 'android',
        deviceId: '   ',
      },
    });
    assert.strictEqual(badDeviceId.status, 400);
    pass('Invalid device ID is rejected');

    // Invalid app version
    const badAppVersion = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: 'ExponentPushToken[version-' + suffix + ']',
        platform: 'android',
        appVersion: 'x'.repeat(65),
      },
    });
    assert.strictEqual(badAppVersion.status, 400);
    pass('Invalid app version is rejected');

    // Same-user duplicate registration is idempotent
    const duplicateToken = 'ExponentPushToken[duplicate-' + suffix + ']';
    const firstDup = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: duplicateToken,
        platform: 'android',
        appVersion: '1.0.0',
      },
    });
    assert.strictEqual(firstDup.status, 201);
    const secondDup = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: duplicateToken,
        platform: 'android',
        appVersion: '2.0.0',
      },
    });
    assert.strictEqual(secondDup.status, 201);
    assert.strictEqual(secondDup.json.data.token.id, firstDup.json.data.token.id);
    assert.strictEqual(secondDup.json.data.token.app_version, '2.0.0');
    pass('Same-user duplicate registration is idempotent and updates metadata');

    // Inactive token reactivation
    const inactiveToken = 'ExponentPushToken[inactive-' + suffix + ']';
    const inactiveFirst = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: inactiveToken,
        platform: 'android',
      },
    });
    assert.strictEqual(inactiveFirst.status, 201);
    const inactiveId = inactiveFirst.json.data.token.id;
    await directClient.query(
      `UPDATE public.device_push_tokens
       SET is_active = FALSE,
           failure_count = 3,
           disabled_reason = 'test_failure'
       WHERE id = $1`,
      [inactiveId]
    );
    const reactivated = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: inactiveToken,
        platform: 'ios',
        appVersion: '3.0.0',
      },
    });
    assert.strictEqual(reactivated.status, 201);
    assert.strictEqual(reactivated.json.data.token.id, inactiveId);
    assert.strictEqual(reactivated.json.data.token.is_active, true);
    assert.strictEqual(reactivated.json.data.token.platform, 'ios');
    assert.strictEqual(reactivated.json.data.token.app_version, '3.0.0');
    const reactivatedRow = await directClient.query<{
      is_active: boolean;
      failure_count: number;
      disabled_reason: string | null;
    }>(
      `SELECT is_active, failure_count, disabled_reason
       FROM public.device_push_tokens
       WHERE id = $1`,
      [inactiveId]
    );
    assert.strictEqual(reactivatedRow.rows[0].is_active, true);
    assert.strictEqual(reactivatedRow.rows[0].failure_count, 0);
    assert.strictEqual(reactivatedRow.rows[0].disabled_reason, null);
    pass('Inactive token is reactivated and failure state is reset');

    // Another user's token registration returns 409
    const sharedToken = 'ExponentPushToken[shared-' + suffix + ']';
    const ownerRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: sharedToken,
        platform: 'android',
      },
    });
    assert.strictEqual(ownerRegister.status, 201);
    const crossRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerB.accessToken,
      body: {
        expoPushToken: sharedToken,
        platform: 'ios',
      },
    });
    assert.strictEqual(crossRegister.status, 409);
    assert.strictEqual(crossRegister.json.error.code, 'PUSH_TOKEN_ALREADY_REGISTERED');
    pass('Another user cannot register an existing token');

    // Concurrent cross-user registration cannot create two owners
    const concurrentToken = 'ExponentPushToken[concurrent-' + suffix + ']';
    const [concurrentA, concurrentB] = await Promise.all([
      apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
        token: customerA.accessToken,
        body: {
          expoPushToken: concurrentToken,
          platform: 'android',
        },
      }),
      apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
        token: customerB.accessToken,
        body: {
          expoPushToken: concurrentToken,
          platform: 'ios',
        },
      }),
    ]);
    const concurrentStatuses = [concurrentA.status, concurrentB.status].sort();
    assert.deepStrictEqual(concurrentStatuses, [201, 409]);
    const concurrentOwners = await directClient.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM public.device_push_tokens
       WHERE expo_push_token = $1`,
      [concurrentToken]
    );
    assert.strictEqual(Number(concurrentOwners.rows[0].count), 1);
    pass('Concurrent cross-user registration leaves exactly one owner');

    // User can remove own token
    const removableToken = 'ExponentPushToken[removable-' + suffix + ']';
    const removableRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: removableToken,
        platform: 'android',
      },
    });
    assert.strictEqual(removableRegister.status, 201);
    const removableId = removableRegister.json.data.token.id;
    const removeOwn = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/notifications/device-tokens/${removableId}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(removeOwn.status, 200);
    assert.strictEqual(removeOwn.json.data.deleted, true);
    assert.strictEqual(removeOwn.json.data.id, removableId);
    pass('User can remove their own token');

    // User cannot remove another user's token
    const otherToken = 'ExponentPushToken[other-owned-' + suffix + ']';
    const otherRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: customerA.accessToken,
      body: {
        expoPushToken: otherToken,
        platform: 'android',
      },
    });
    assert.strictEqual(otherRegister.status, 201);
    const otherId = otherRegister.json.data.token.id;
    const removeOther = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/notifications/device-tokens/${otherId}`,
      { token: customerB.accessToken }
    );
    assert.strictEqual(removeOther.status, 404);
    assert.strictEqual(removeOther.json.error.code, 'DEVICE_PUSH_TOKEN_NOT_FOUND');
    pass('User cannot remove another user token');

    // Missing token ID
    const removeMissing = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/v1/notifications/device-tokens/${crypto.randomUUID()}`,
      { token: customerA.accessToken }
    );
    assert.strictEqual(removeMissing.status, 404);
    assert.strictEqual(removeMissing.json.error.code, 'DEVICE_PUSH_TOKEN_NOT_FOUND');
    pass('Missing token ID returns 404');

    // Invalid token ID format
    const removeBadId = await apiRequest(
      baseUrl,
      'DELETE',
      '/api/v1/notifications/device-tokens/not-a-uuid',
      { token: customerA.accessToken }
    );
    assert.strictEqual(removeBadId.status, 400);
    pass('Invalid token ID format returns 400');

    // Suspended account registration
    const suspendedRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: suspendedUser.accessToken,
      body: {
        expoPushToken: 'ExponentPushToken[suspended-' + suffix + ']',
        platform: 'android',
      },
    });
    assert.strictEqual(suspendedRegister.status, 403);
    pass('Suspended account registration is rejected');

    // Deactivated account registration
    const deactivatedRegister = await apiRequest(baseUrl, 'POST', '/api/v1/notifications/device-tokens', {
      token: deactivatedUser.accessToken,
      body: {
        expoPushToken: 'ExponentPushToken[deactivated-' + suffix + ']',
        platform: 'android',
      },
    });
    assert.strictEqual(deactivatedRegister.status, 403);
    pass('Deactivated account registration is rejected');

    console.log('\nAll Phase 5 Device Push Token API tests passed cleanly!');
  } finally {
    for (const userId of createdUserIds) {
      await directClient
        .query(`DELETE FROM public.device_push_tokens WHERE user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.notifications WHERE recipient_user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.artisan_profiles WHERE user_id = $1`, [userId])
        .catch(() => {});
      await directClient
        .query(`DELETE FROM public.users WHERE id = $1`, [userId])
        .catch(() => {});
      await deleteSupabaseUser(userId);
    }

    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  runPhase5DevicePushTokensTests(true).catch((err) => {
    console.error(
      'Phase 5 Device Push Token API test suite failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
