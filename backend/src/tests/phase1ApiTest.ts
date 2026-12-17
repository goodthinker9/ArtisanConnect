import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';

import { createDirectClient } from '../../database/scripts/dbClient';
import { createApp } from '../app';
import { pool } from '../config/db';
import { env } from '../config/env';

interface CreatedAuthUser {
  id: string;
  email: string;
  password: string;
  accessToken: string;
}

async function createAndSignInSupabaseUser(
  email: string,
  fullName: string
): Promise<CreatedAuthUser> {
  const password = `TestPass!${crypto.randomBytes(8).toString('hex')}`;

  const createResp = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.SUPABASE_SECRET_KEY,
      'User-Agent': 'ArtisanConnect-Phase1-Test/1.0',
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role: 'admin', // deliberately test that DB trigger ignores untrusted client metadata role
      },
    }),
  });

  if (!createResp.ok) {
    const errText = await createResp.text();
    throw new Error(`Failed to create Supabase test user (${createResp.status}): ${errText}`);
  }

  const created = (await createResp.json()) as { id: string };

  const tokenResp = await fetch(
    `${env.SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        'User-Agent': 'ArtisanConnect-Phase1-Test/1.0',
      },
      body: JSON.stringify({ email, password }),
    }
  );

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    throw new Error(`Failed to sign in Supabase test user (${tokenResp.status}): ${errText}`);
  }

  const tokenData = (await tokenResp.json()) as { access_token: string };
  return {
    id: created.id,
    email,
    password,
    accessToken: tokenData.access_token,
  };
}

async function deleteSupabaseUser(userId: string): Promise<void> {
  await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    method: 'DELETE',
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      'User-Agent': 'ArtisanConnect-Phase1-Test/1.0',
    },
  }).catch(() => {});
}

async function apiRequest(
  baseUrl: string,
  method: string,
  path: string,
  options?: { token?: string; body?: unknown }
): Promise<{ status: number; json: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const resp = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await resp.json()) as Record<string, any>;
  return { status: resp.status, json };
}

async function runPhase1ApiTests(): Promise<void> {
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

    // 1. Health endpoint
    const health = await apiRequest(baseUrl, 'GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json.status, 'ok');
    assert.strictEqual(health.json.database, 'connected');
    pass('GET /health returns 200 with connected PostgreSQL pool');

    // 2. Missing token
    const missingToken = await apiRequest(baseUrl, 'GET', '/api/v1/auth/me');
    assert.strictEqual(missingToken.status, 401);
    assert.strictEqual(missingToken.json.error?.code, 'UNAUTHORIZED');
    pass('Missing Authorization header returns 401 UNAUTHORIZED');

    // 3. Invalid token
    const invalidToken = await apiRequest(baseUrl, 'GET', '/api/v1/auth/me', {
      token: 'not.a.valid.jwt',
    });
    assert.strictEqual(invalidToken.status, 401);
    assert.strictEqual(invalidToken.json.error?.code, 'INVALID_TOKEN');
    pass('Invalid JWT token returns 401 INVALID_TOKEN');

    // Provision ephemeral real Supabase Auth users & tokens
    const customerA = await createAndSignInSupabaseUser(
      `phase1-cust-a-${suffix}@example.com`,
      'Abebe Customer'
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase1-cust-b-${suffix}@example.com`,
      'Birtukan Customer'
    );
    createdUserIds.push(customerB.id);

    const artisanUser = await createAndSignInSupabaseUser(
      `phase1-artisan-${suffix}@example.com`,
      'Tadesse Weaver'
    );
    createdUserIds.push(artisanUser.id);

    const suspendedUser = await createAndSignInSupabaseUser(
      `phase1-suspended-${suffix}@example.com`,
      'Suspended User'
    );
    createdUserIds.push(suspendedUser.id);

    // Promote artisan, add sample artisan profile, and suspend test account in DB
    await directClient.connect();
    await directClient.query(`UPDATE public.users SET role = 'artisan' WHERE id = $1`, [
      artisanUser.id,
    ]);
    await directClient.query(
      `INSERT INTO public.artisan_profiles (user_id, business_name, slug, craft_specialty, region, city)
       VALUES ($1, 'Shiro Meda API Test', $2, 'Handloom Weaving', 'Addis Ababa', 'Gullele')`,
      [artisanUser.id, `shiro-meda-api-${suffix}`]
    );
    await directClient.query(
      `UPDATE public.users SET account_status = 'suspended' WHERE id = $1`,
      [suspendedUser.id]
    );

    // 4. Valid customer token (verifies metadata role='admin' was ignored -> role='customer')
    const custMe = await apiRequest(baseUrl, 'GET', '/api/v1/auth/me', {
      token: customerA.accessToken,
    });
    assert.strictEqual(custMe.status, 200);
    assert.strictEqual(custMe.json.data.user.role, 'customer');
    assert.strictEqual(custMe.json.data.user.account_status, 'active');
    assert.strictEqual(custMe.json.data.artisan_profile, null);
    pass('GET /api/v1/auth/me with valid customer token returns authoritative customer role');

    // 5. Valid artisan token
    const artMe = await apiRequest(baseUrl, 'GET', '/api/v1/auth/me', {
      token: artisanUser.accessToken,
    });
    assert.strictEqual(artMe.status, 200);
    assert.strictEqual(artMe.json.data.user.role, 'artisan');
    assert.strictEqual(artMe.json.data.artisan_profile.business_name, 'Shiro Meda API Test');
    pass('GET /api/v1/auth/me with valid artisan token returns artisan role and profile summary');

    // 6. Suspended account rejected
    const suspMe = await apiRequest(baseUrl, 'GET', '/api/v1/auth/me', {
      token: suspendedUser.accessToken,
    });
    assert.strictEqual(suspMe.status, 403);
    assert.strictEqual(suspMe.json.error?.code, 'ACCOUNT_INACTIVE');
    pass('Suspended account is rejected with 403 ACCOUNT_INACTIVE');

    // 7. Profile retrieval & update + role/status escalation rejection
    const getProf = await apiRequest(baseUrl, 'GET', '/api/v1/users/me', {
      token: customerA.accessToken,
    });
    assert.strictEqual(getProf.status, 200);
    assert.strictEqual(getProf.json.data.user.full_name, 'Abebe Customer');

    const patchProf = await apiRequest(baseUrl, 'PATCH', '/api/v1/users/me', {
      token: customerA.accessToken,
      body: {
        full_name: 'Abebe Bekele',
        phone_number: '+251 91 234 5678',
      },
    });
    assert.strictEqual(patchProf.status, 200);
    assert.strictEqual(patchProf.json.data.user.full_name, 'Abebe Bekele');
    assert.strictEqual(patchProf.json.data.user.phone_number, '+251 91 234 5678');

    const escalateRole = await apiRequest(baseUrl, 'PATCH', '/api/v1/users/me', {
      token: customerA.accessToken,
      body: {
        full_name: 'Hacker',
        role: 'admin',
      },
    });
    assert.strictEqual(escalateRole.status, 403);
    assert.strictEqual(escalateRole.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');

    const escalateStatus = await apiRequest(baseUrl, 'PATCH', '/api/v1/users/me', {
      token: customerA.accessToken,
      body: {
        account_status: 'suspended',
      },
    });
    assert.strictEqual(escalateStatus.status, 403);
    assert.strictEqual(escalateStatus.json.error?.code, 'FORBIDDEN_FIELD_UPDATE');
    pass('Profile GET/PATCH works and rejects self-modifying role or account_status (403)');

    // 8. Address validation & CRUD
    const badAddr = await apiRequest(baseUrl, 'POST', '/api/v1/addresses', {
      token: customerA.accessToken,
      body: {
        recipient_name: 'A',
        phone_number: 'bad',
        region: '',
        city: '',
        street_address: '12',
      },
    });
    assert.strictEqual(badAddr.status, 400);
    assert.strictEqual(badAddr.json.error?.code, 'VALIDATION_ERROR');

    const createAddr1 = await apiRequest(baseUrl, 'POST', '/api/v1/addresses', {
      token: customerA.accessToken,
      body: {
        label: 'Home',
        recipient_name: 'Abebe Bekele',
        phone_number: '0911223344',
        region: 'Addis Ababa',
        city: 'Bole',
        street_address: 'Cameroon Street, House 14',
        delivery_instructions: 'Call at gate',
        is_default: true,
      },
    });
    assert.strictEqual(createAddr1.status, 201);
    const addr1Id = createAddr1.json.data.address.id as string;
    assert.strictEqual(createAddr1.json.data.address.is_default, true);

    const createAddr2 = await apiRequest(baseUrl, 'POST', '/api/v1/addresses', {
      token: customerA.accessToken,
      body: {
        label: 'Office',
        recipient_name: 'Abebe Bekele',
        phone_number: '+251911223344',
        region: 'Addis Ababa',
        city: 'Kirkos',
        street_address: 'Meskel Square Building 4',
        is_default: true,
      },
    });
    assert.strictEqual(createAddr2.status, 201);
    const addr2Id = createAddr2.json.data.address.id as string;

    const listAddrs = await apiRequest(baseUrl, 'GET', '/api/v1/addresses', {
      token: customerA.accessToken,
    });
    assert.strictEqual(listAddrs.status, 200);
    assert.strictEqual(listAddrs.json.data.addresses.length, 2);
    // addr2 should now be default and addr1 automatically cleared
    const a1Check = listAddrs.json.data.addresses.find((a: any) => a.id === addr1Id);
    const a2Check = listAddrs.json.data.addresses.find((a: any) => a.id === addr2Id);
    assert.strictEqual(a1Check.is_default, false);
    assert.strictEqual(a2Check.is_default, true);

    const getOneAddr = await apiRequest(baseUrl, 'GET', `/api/v1/addresses/${addr1Id}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(getOneAddr.status, 200);
    assert.strictEqual(getOneAddr.json.data.address.city, 'Bole');

    const patchAddr1 = await apiRequest(baseUrl, 'PATCH', `/api/v1/addresses/${addr1Id}`, {
      token: customerA.accessToken,
      body: {
        city: 'Yeka',
        delivery_instructions: 'Second floor entrance',
      },
    });
    assert.strictEqual(patchAddr1.status, 200);
    assert.strictEqual(patchAddr1.json.data.address.city, 'Yeka');
    pass('Address validation, creation, default-switching, listing, single-get, and update pass');

    // 9. Cross-user access rejection (Customer B cannot read, update, or delete Customer A's address)
    const bList = await apiRequest(baseUrl, 'GET', '/api/v1/addresses', {
      token: customerB.accessToken,
    });
    assert.strictEqual(bList.status, 200);
    assert.strictEqual(bList.json.data.addresses.length, 0);

    const bGetA = await apiRequest(baseUrl, 'GET', `/api/v1/addresses/${addr1Id}`, {
      token: customerB.accessToken,
    });
    assert.strictEqual(bGetA.status, 404);

    const bPatchA = await apiRequest(baseUrl, 'PATCH', `/api/v1/addresses/${addr1Id}`, {
      token: customerB.accessToken,
      body: { city: 'Hijacked' },
    });
    assert.strictEqual(bPatchA.status, 404);

    const bDeleteA = await apiRequest(baseUrl, 'DELETE', `/api/v1/addresses/${addr1Id}`, {
      token: customerB.accessToken,
    });
    assert.strictEqual(bDeleteA.status, 404);
    pass('Cross-user address GET, PATCH, DELETE, and list isolation strictly enforced');

    // 10. Delete Customer A address
    const delAddr1 = await apiRequest(baseUrl, 'DELETE', `/api/v1/addresses/${addr1Id}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(delAddr1.status, 200);
    assert.strictEqual(delAddr1.json.data.deleted, true);

    const afterDel = await apiRequest(baseUrl, 'GET', `/api/v1/addresses/${addr1Id}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(afterDel.status, 404);
    pass('Address deletion removes owned record and subsequent GET returns 404');

    console.log('\nAll Phase 1 Express API tests passed cleanly!');
  } finally {
    for (const userId of createdUserIds) {
      await deleteSupabaseUser(userId);
    }
    await directClient.end().catch(() => {});
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await pool.end().catch(() => {});
  }
}

runPhase1ApiTests().catch((err) => {
  console.error('Phase 1 API test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
