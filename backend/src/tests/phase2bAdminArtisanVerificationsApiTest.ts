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

function buildMultipart(
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer }
): { body: Buffer; contentType: string } {
  const boundary = `----ArtisanConnectBoundary${crypto.randomBytes(8).toString('hex')}`;
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
  parts.push(file.data);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function uploadDoc(baseUrl: string, token: string, fields: Record<string, string>, file: { name: string; type: string; data: Buffer }): Promise<{ status: number; json: any }> {
  const { body, contentType } = buildMultipart(fields, file);
  const resp = await fetch(`${baseUrl}/api/v1/artisans/me/documents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType },
    body: body as any,
  });
  const json = (await resp.json()) as any;
  return { status: resp.status, json };
}

async function createProfile(baseUrl: string, token: string, suffix: string, label: string): Promise<string> {
  const res = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
    token,
    body: {
      business_name: `${label} ${suffix}`,
      slug: `${label.toLowerCase().replace(/\\s+/g, '-')}-${suffix}`,
      craft_specialty: 'Weaving',
      region: 'Addis Ababa',
      city: 'Bole',
    },
  });
  assert.strictEqual(res.status, 201, `profile create failed: ${JSON.stringify(res.json)}`);
  return res.json.data.artisan_profile.id as string;
}

async function makePendingProfile(baseUrl: string, token: string, suffix: string, label: string): Promise<{ profileId: string }> {
  const profileId = await createProfile(baseUrl, token, suffix, label);
  const tinyPdf = Buffer.from('%PDF-1.4\\n1 0 obj\\n<<>>\\nendobj\\ntrailer\\n<<>>\\n%%EOF', 'utf8');
  const up = await uploadDoc(baseUrl, token, { document_type: 'national_id' }, { name: 'id.pdf', type: 'application/pdf', data: tinyPdf });
  assert.strictEqual(up.status, 201, `doc upload failed: ${JSON.stringify(up.json)}`);
  return { profileId };
}

export async function runPhase2bAdminArtisanVerificationsTests(closePool = false): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const uploadedPaths: string[] = [];
  const directClient = createDirectClient();
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);
  const tinyPdf = Buffer.from('%PDF-1.4\\n1 0 obj\\n<<>>\\nendobj\\ntrailer\\n<<>>\\n%%EOF', 'utf8');

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    const getProfileNotifications = async (profileId: string) => {
      const res = await directClient.query<{
        id: string;
        recipient_user_id: string;
        notification_type: string;
        title: string;
        body: string;
        related_entity_type: string | null;
        related_entity_id: string | null;
        metadata: Record<string, any>;
        idempotency_key: string | null;
      }>(
        `SELECT id, recipient_user_id, notification_type, title, body,
                related_entity_type, related_entity_id, metadata, idempotency_key
         FROM public.notifications
         WHERE related_entity_type = 'artisan_profile' AND related_entity_id = $1::uuid
         ORDER BY created_at ASC, id ASC`,
        [profileId]
      );
      return res.rows;
    };

    const getOtherRecipientProfileNotificationCount = async (
      profileId: string,
      excludedRecipientId: string
    ): Promise<number> => {
      const res = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c
         FROM public.notifications
         WHERE related_entity_type = 'artisan_profile'
           AND related_entity_id = $1::uuid
           AND recipient_user_id <> $2::uuid`,
        [profileId, excludedRecipientId]
      );
      return Number(res.rows[0].c);
    };

    // Admin user
    const adminUser = await createAndSignInSupabaseUser(`phase2b-adminver-${suffix}@example.com`, 'Admin User');
    createdUserIds.push(adminUser.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [adminUser.id]);

    // Non-admin user
    const customerUser = await createAndSignInSupabaseUser(`phase2b-custver-${suffix}@example.com`, 'Customer User');
    createdUserIds.push(customerUser.id);

    // 1. Unauthenticated access
    const unauthList = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications');
    assert.strictEqual(unauthList.status, 401);
    pass('Unauthenticated admin verification access returns 401');

    // 2. Non-admin access
    const nonAdminList = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications', { token: customerUser.accessToken });
    assert.strictEqual(nonAdminList.status, 403);
    pass('Non-admin admin verification access returns 403');

    // Target profile for successful approval
    const targetUser = await createAndSignInSupabaseUser(`phase2b-target-${suffix}@example.com`, 'Target Artisan');
    createdUserIds.push(targetUser.id);
    const { profileId: targetProfileId } = await makePendingProfile(baseUrl, targetUser.accessToken, suffix, 'Target');

    // Inactive owner
    const inactiveUser = await createAndSignInSupabaseUser(`phase2b-inactive-${suffix}@example.com`, 'Inactive Artisan');
    createdUserIds.push(inactiveUser.id);
    const { profileId: inactiveProfileId } = await makePendingProfile(baseUrl, inactiveUser.accessToken, suffix, 'Inactive');
    await directClient.query(`UPDATE public.users SET account_status = 'suspended' WHERE id = $1`, [inactiveUser.id]);

    // Incomplete application (pending, no docs)
    const incompleteUser = await createAndSignInSupabaseUser(`phase2b-incomplete-${suffix}@example.com`, 'Incomplete Artisan');
    createdUserIds.push(incompleteUser.id);
    const incompleteProfileId = await createProfile(baseUrl, incompleteUser.accessToken, suffix, 'Incomplete');
    await directClient.query(`UPDATE public.artisan_profiles SET verification_status = 'pending' WHERE id = $1`, [incompleteProfileId]);

    // Self-review admin profile
    const selfAdmin = await createAndSignInSupabaseUser(`phase2b-selfadmin-${suffix}@example.com`, 'Self Admin');
    createdUserIds.push(selfAdmin.id);
    await directClient.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [selfAdmin.id]);
    const selfProfileId = await createProfile(baseUrl, selfAdmin.accessToken, suffix, 'SelfAdmin');
    const selfDoc = await uploadDoc(baseUrl, selfAdmin.accessToken, { document_type: 'national_id' }, { name: 'self.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(selfDoc.status, 201);
    assert.strictEqual(selfDoc.json.data.document.storage_path, undefined);

    // Rejection target
    const rejectUser = await createAndSignInSupabaseUser(`phase2b-reject-${suffix}@example.com`, 'Reject Artisan');
    createdUserIds.push(rejectUser.id);
    const { profileId: rejectProfileId } = await makePendingProfile(baseUrl, rejectUser.accessToken, suffix, 'Reject');

    // Suspension target (start approved)
    const suspendUser = await createAndSignInSupabaseUser(`phase2b-suspend-${suffix}@example.com`, 'Suspend Artisan');
    createdUserIds.push(suspendUser.id);
    const { profileId: suspendProfileId } = await makePendingProfile(baseUrl, suspendUser.accessToken, suffix, 'Suspend');
    // approve first
    const suspApprove = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${suspendProfileId}/approve`, {
      token: adminUser.accessToken,
      body: { review_notes: 'approve for suspension test' },
    });
    assert.strictEqual(suspApprove.status, 200);

    // Reopen rejected target
    const reopenRejUser = await createAndSignInSupabaseUser(`phase2b-reopenrej-${suffix}@example.com`, 'Reopen Rej');
    createdUserIds.push(reopenRejUser.id);
    const { profileId: reopenRejProfileId } = await makePendingProfile(baseUrl, reopenRejUser.accessToken, suffix, 'ReopenRej');
    await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${reopenRejProfileId}/reject`, {
      token: adminUser.accessToken,
      body: { review_notes: 'reject for reopen test', rejection_reasons: ['missing info'] },
    });

    // Reopen suspended target
    const reopenSuspUser = await createAndSignInSupabaseUser(`phase2b-reopensusp-${suffix}@example.com`, 'Reopen Susp');
    createdUserIds.push(reopenSuspUser.id);
    const { profileId: reopenSuspProfileId } = await makePendingProfile(baseUrl, reopenSuspUser.accessToken, suffix, 'ReopenSusp');
    await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${reopenSuspProfileId}/approve`, {
      token: adminUser.accessToken,
      body: { review_notes: 'approve for reopen suspended test' },
    });
    await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${reopenSuspProfileId}/suspend`, {
      token: adminUser.accessToken,
      body: { review_notes: 'suspend for reopen test' },
    });

    // Concurrent target
    const concUser = await createAndSignInSupabaseUser(`phase2b-conc-${suffix}@example.com`, 'Conc Artisan');
    createdUserIds.push(concUser.id);
    const { profileId: concProfileId } = await makePendingProfile(baseUrl, concUser.accessToken, suffix, 'Conc');

    // Rollback target
    const rollbackUser = await createAndSignInSupabaseUser(`phase2b-rollback-${suffix}@example.com`, 'Rollback Artisan');
    createdUserIds.push(rollbackUser.id);
    const { profileId: rollbackProfileId } = await makePendingProfile(baseUrl, rollbackUser.accessToken, suffix, 'Rollback');

    // 3. Admin list and detail
    const listRes = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications', { token: adminUser.accessToken });
    assert.strictEqual(listRes.status, 200);
    assert.ok(Array.isArray(listRes.json.data.profiles));
    assert.ok(listRes.json.data.pagination);
    pass('Admin list verification queue returns 200');

    const detailRes = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${targetProfileId}`, { token: adminUser.accessToken });
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.json.data.profile.id, targetProfileId);
    assert.ok(Array.isArray(detailRes.json.data.documents));
    assert.ok(Array.isArray(detailRes.json.data.reviews));
    pass('Admin verification detail returns profile, documents, and reviews');

    // 4. Pagination and filtering
    const pageRes = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications?page=1&limit=2', { token: adminUser.accessToken });
    assert.strictEqual(pageRes.status, 200);
    assert.strictEqual(pageRes.json.data.profiles.length <= 2, true);
    assert.strictEqual(pageRes.json.data.pagination.limit, 2);
    pass('Verification queue pagination works');

    const filterRes = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications?verification_status=pending', { token: adminUser.accessToken });
    assert.strictEqual(filterRes.status, 200);
    for (const p of filterRes.json.data.profiles) {
      assert.strictEqual(p.verification_status, 'pending');
    }
    pass('Verification queue status filter works');

    const searchRes = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications?search=Target`, { token: adminUser.accessToken });
    assert.strictEqual(searchRes.status, 200);
    assert.ok(searchRes.json.data.profiles.some((p: any) => p.id === targetProfileId));
    pass('Verification queue search works');

    // 5. Self-review prevention
    const selfApprove = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${selfProfileId}/approve`, {
      token: selfAdmin.accessToken,
      body: { review_notes: 'self approve attempt' },
    });
    assert.strictEqual(selfApprove.status, 403);
    assert.strictEqual(selfApprove.json.error.code, 'SELF_REVIEW_NOT_ALLOWED');
    pass('Self-review is prevented');

    // 6. Approval blocked for inactive account
    const inactiveApprove = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${inactiveProfileId}/approve`, {
      token: adminUser.accessToken,
      body: { review_notes: 'approve inactive' },
    });
    assert.strictEqual(inactiveApprove.status, 409);
    assert.strictEqual(inactiveApprove.json.error.code, 'OWNER_ACCOUNT_INACTIVE');
    pass('Approval blocked for inactive owner account');

    // 7. Approval blocked for incomplete application
    const incompleteApprove = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${incompleteProfileId}/approve`, {
      token: adminUser.accessToken,
      body: { review_notes: 'approve incomplete' },
    });
    assert.strictEqual(incompleteApprove.status, 409);
    assert.ok(['INCOMPLETE_APPLICATION', 'INVALID_STATUS_TRANSITION'].includes(incompleteApprove.json.error.code));
    pass('Approval blocked for incomplete application');

    // 8. Successful approval and role update
    const approveRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${targetProfileId}/approve`, {
      token: adminUser.accessToken,
      body: { review_notes: 'All documents verified' },
    });
    assert.strictEqual(approveRes.status, 200);
    assert.strictEqual(approveRes.json.data.profile.verification_status, 'approved');
    assert.ok(approveRes.json.data.profile.verified_at);
    assert.strictEqual(approveRes.json.data.profile.verified_by, adminUser.id);

    const ownerRes = await directClient.query<{ role: string }>(`SELECT role FROM public.users WHERE id = $1`, [targetUser.id]);
    assert.strictEqual(ownerRes.rows[0].role, 'artisan');
    pass('Successful approval updates profile and user role');

    // 9. Rejection and reasons persistence
    const rejectRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${rejectProfileId}/reject`, {
      token: adminUser.accessToken,
      body: { review_notes: 'Missing workshop photo', rejection_reasons: ['photo unclear', 'id expired'] },
    });
    assert.strictEqual(rejectRes.status, 200);
    assert.strictEqual(rejectRes.json.data.profile.verification_status, 'rejected');

    const rejectDetail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${rejectProfileId}`, { token: adminUser.accessToken });
    assert.strictEqual(rejectDetail.status, 200);
    const rejReview = rejectDetail.json.data.reviews[0];
    assert.strictEqual(rejReview.decision, 'rejected');
    assert.deepStrictEqual(rejReview.rejection_reasons, ['photo unclear', 'id expired']);
    assert.strictEqual(rejReview.review_notes, 'Missing workshop photo');
    pass('Rejection persists review notes and reasons');

    // 10. Suspension
    const suspendRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${suspendProfileId}/suspend`, {
      token: adminUser.accessToken,
      body: { review_notes: 'Policy violation' },
    });
    assert.strictEqual(suspendRes.status, 200);
    assert.strictEqual(suspendRes.json.data.profile.verification_status, 'suspended');
    pass('Suspension updates profile status');

    // 11. Reopening rejected and suspended
    const reopenRejRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${reopenRejProfileId}/reopen`, {
      token: adminUser.accessToken,
      body: { review_notes: 'Resubmitted documents' },
    });
    assert.strictEqual(reopenRejRes.status, 200);
    assert.strictEqual(reopenRejRes.json.data.profile.verification_status, 'pending');

    const reopenSuspRes = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${reopenSuspProfileId}/reopen`, {
      token: adminUser.accessToken,
      body: { review_notes: 'Issue resolved' },
    });
    assert.strictEqual(reopenSuspRes.status, 200);
    assert.strictEqual(reopenSuspRes.json.data.profile.verification_status, 'pending');
    pass('Reopening rejected and suspended profiles works');

    // 12. Invalid transitions
    const invalidApprove = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${targetProfileId}/approve`, {
      token: adminUser.accessToken,
      body: { review_notes: 'duplicate approve' },
    });
    assert.strictEqual(invalidApprove.status, 409);
    assert.strictEqual(invalidApprove.json.error.code, 'INVALID_STATUS_TRANSITION');

    const invalidReopen = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${targetProfileId}/reopen`, {
      token: adminUser.accessToken,
      body: { review_notes: 'reopen approved' },
    });
    assert.strictEqual(invalidReopen.status, 409);
    assert.strictEqual(invalidReopen.json.error.code, 'INVALID_STATUS_TRANSITION');
    pass('Invalid transitions are rejected');

    // 13. Concurrent decisions
    const [c1, c2] = await Promise.all([
      apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${concProfileId}/approve`, {
        token: adminUser.accessToken,
        body: { review_notes: 'concurrent 1' },
      }),
      apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${concProfileId}/approve`, {
        token: adminUser.accessToken,
        body: { review_notes: 'concurrent 2' },
      }),
    ]);
    const statuses = [c1.status, c2.status].sort();
    assert.deepStrictEqual(statuses, [200, 409]);
    pass('Concurrent decisions on one profile are serialized');

    // 14. Transaction rollback after simulated later-step failure (mocked DB)
    {
      let throwOnInsert = true;
      const originalConnect = pool.connect.bind(pool);
      const errorLogs: any[] = [];
      const originalConsoleError = console.error;
      console.error = (...args: any[]) => { errorLogs.push(args); };
      pool.connect = (async () => {
        const client = await originalConnect();
        const originalQuery = client.query.bind(client);
        client.query = (async (sql: any, params?: any) => {
          if (throwOnInsert && typeof sql === 'string' && sql.includes('INSERT INTO public.artisan_verification_reviews')) {
            throw new Error('simulated review insert failure');
          }
          return originalQuery(sql, params);
        }) as any;
        return client;
      }) as any;

      const beforeStatus = await directClient.query<{ verification_status: string; verified_by: string | null }>(
        `SELECT verification_status, verified_by FROM public.artisan_profiles WHERE id = $1`,
        [rollbackProfileId]
      );
      const beforeRole = await directClient.query<{ role: string }>(
        `SELECT role FROM public.users WHERE id = (SELECT user_id FROM public.artisan_profiles WHERE id = $1)`,
        [rollbackProfileId]
      );

      let status = 0;
      let code: string | undefined;
      try {
        const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${rollbackProfileId}/approve`, {
          token: adminUser.accessToken,
          body: { review_notes: 'rollback test' },
        });
        status = res.status;
        code = res.json.error?.code;
      } finally {
        throwOnInsert = false;
        pool.connect = originalConnect as any;
        console.error = originalConsoleError;
      }

      assert.strictEqual(status, 500);
      assert.strictEqual(code, 'DATABASE_ERROR');

      const afterStatus = await directClient.query<{ verification_status: string; verified_by: string | null }>(
        `SELECT verification_status, verified_by FROM public.artisan_profiles WHERE id = $1`,
        [rollbackProfileId]
      );
      const afterRole = await directClient.query<{ role: string }>(
        `SELECT role FROM public.users WHERE id = (SELECT user_id FROM public.artisan_profiles WHERE id = $1)`,
        [rollbackProfileId]
      );
      assert.strictEqual(afterStatus.rows[0].verification_status, beforeStatus.rows[0].verification_status);
      assert.strictEqual(afterStatus.rows[0].verified_by, beforeStatus.rows[0].verified_by);
      assert.strictEqual(afterRole.rows[0].role, beforeRole.rows[0].role);
      // raw DB error not leaked
      const allLogs = JSON.stringify(errorLogs);
      assert.ok(!allLogs.includes('simulated review insert failure'));
      pass('Transaction rolls back after simulated later-step failure (mocked DB)');
    }

    // 15. Document and review history preservation
    const historyDetail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${targetProfileId}`, { token: adminUser.accessToken });
    assert.strictEqual(historyDetail.status, 200);
    assert.ok(historyDetail.json.data.documents.length >= 1);
    assert.ok(historyDetail.json.data.reviews.length >= 1);
    pass('Document and review history are preserved');

    // 16. Unauthorized document access
    const unauthDetail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${targetProfileId}`, { token: customerUser.accessToken });
    assert.strictEqual(unauthDetail.status, 403);
    pass('Unauthorized admin verification detail access returns 403');

    // 17. Signed URL access behavior
    const signedDetail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${targetProfileId}`, { token: adminUser.accessToken });
    assert.strictEqual(signedDetail.status, 200);
    const firstDoc = signedDetail.json.data.documents[0];
    assert.ok(typeof firstDoc.signed_url === 'string');
    const signedFetch = await fetch(firstDoc.signed_url);
    assert.strictEqual(signedFetch.status, 200);
    pass('Admin signed document URL works');

    // Additional correction tests

    // Old-round documents cannot satisfy approval
    {
      const u = await createAndSignInSupabaseUser(`phase2b-oldround-${suffix}@example.com`, 'Old Round Artisan');
      createdUserIds.push(u.id);
      const profileId = await createProfile(baseUrl, u.accessToken, suffix, 'OldRound');
      const up1 = await uploadDoc(baseUrl, u.accessToken, { document_type: 'national_id' }, { name: 'r1.pdf', type: 'application/pdf', data: tinyPdf });
      assert.strictEqual(up1.status, 201);
      await directClient.query(`UPDATE public.artisan_profiles SET verification_status = 'rejected' WHERE id = $1`, [profileId]);
      const up2 = await uploadDoc(baseUrl, u.accessToken, { document_type: 'national_id' }, { name: 'r2.pdf', type: 'application/pdf', data: tinyPdf });
      assert.strictEqual(up2.status, 201);
      const docs = await directClient.query<{ id: string; submission_round: number }>(`SELECT id, submission_round FROM public.artisan_verification_documents WHERE artisan_profile_id = $1 ORDER BY submission_round DESC, created_at DESC LIMIT 1`, [profileId]);
      await directClient.query(`UPDATE public.artisan_verification_documents SET document_status = 'rejected' WHERE id = $1`, [docs.rows[0].id]);
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/approve`, { token: adminUser.accessToken, body: { review_notes: 'old round test' } });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error?.code, 'INCOMPLETE_APPLICATION');
      pass('Old-round documents cannot satisfy approval');
    }

    // Rejected documents cannot satisfy approval
    {
      const u = await createAndSignInSupabaseUser(`phase2b-rejecteddoc-${suffix}@example.com`, 'Rejected Doc Artisan');
      createdUserIds.push(u.id);
      const profileId = await createProfile(baseUrl, u.accessToken, suffix, 'RejectedDoc');
      const up = await uploadDoc(baseUrl, u.accessToken, { document_type: 'national_id' }, { name: 'rej.pdf', type: 'application/pdf', data: tinyPdf });
      assert.strictEqual(up.status, 201);
      await directClient.query(`UPDATE public.artisan_verification_documents SET document_status = 'rejected' WHERE artisan_profile_id = $1`, [profileId]);
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/approve`, { token: adminUser.accessToken, body: { review_notes: 'rejected doc test' } });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error?.code, 'INCOMPLETE_APPLICATION');
      pass('Rejected documents cannot satisfy approval');
    }

    // Superseded documents cannot satisfy approval
    {
      const u = await createAndSignInSupabaseUser(`phase2b-supersededdoc-${suffix}@example.com`, 'Superseded Doc Artisan');
      createdUserIds.push(u.id);
      const profileId = await createProfile(baseUrl, u.accessToken, suffix, 'SupersededDoc');
      const up = await uploadDoc(baseUrl, u.accessToken, { document_type: 'national_id' }, { name: 'sup.pdf', type: 'application/pdf', data: tinyPdf });
      assert.strictEqual(up.status, 201);
      await directClient.query(`UPDATE public.artisan_verification_documents SET document_status = 'superseded' WHERE artisan_profile_id = $1`, [profileId]);
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/approve`, { token: adminUser.accessToken, body: { review_notes: 'superseded doc test' } });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error?.code, 'INCOMPLETE_APPLICATION');
      pass('Superseded documents cannot satisfy approval');
    }

    // storage_path is absent from detail response
    {
      const detail = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${targetProfileId}`, { token: adminUser.accessToken });
      assert.strictEqual(detail.status, 200);
      const firstDoc = detail.json.data.documents[0];
      assert.strictEqual(firstDoc.storage_path, undefined);
      assert.ok(firstDoc.signed_url);
      pass('storage_path is absent from the admin verification response');
    }

    // Invalid UUID path parameter
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications/not-a-uuid', { token: adminUser.accessToken });
      assert.strictEqual(res.status, 400);
      pass('Invalid UUID path parameter returns 400');
    }

    // Unknown request-body fields are rejected
    {
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${incompleteProfileId}/approve`, {
        token: adminUser.accessToken,
        body: { review_notes: 'x', unexpected: 'y' },
      });
      assert.strictEqual(res.status, 400);
      pass('Unknown request-body fields are rejected');
    }

    // Over-long review notes are rejected
    {
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${incompleteProfileId}/approve`, {
        token: adminUser.accessToken,
        body: { review_notes: 'a'.repeat(2001) },
      });
      assert.strictEqual(res.status, 400);
      pass('Over-long review notes are rejected');
    }

    // Invalid rejection reason arrays are rejected
    {
      const emptyReason = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${incompleteProfileId}/reject`, {
        token: adminUser.accessToken,
        body: { review_notes: 'x', rejection_reasons: [''] },
      });
      assert.strictEqual(emptyReason.status, 400);
      const tooMany = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${incompleteProfileId}/reject`, {
        token: adminUser.accessToken,
        body: { review_notes: 'x', rejection_reasons: Array(21).fill('reason') },
      });
      assert.strictEqual(tooMany.status, 400);
      pass('Invalid rejection reason arrays are rejected');
    }

    // Repeated suspension
    {
      const u = await createAndSignInSupabaseUser(`phase2b-repeatsusp-${suffix}@example.com`, 'Repeat Susp Artisan');
      createdUserIds.push(u.id);
      const profileId = await makePendingProfile(baseUrl, u.accessToken, suffix, 'RepeatSusp').then((r) => r.profileId);
      const first = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/suspend`, { token: adminUser.accessToken, body: { review_notes: 'first suspend' } });
      assert.strictEqual(first.status, 200);
      assert.strictEqual((await getProfileNotifications(profileId)).length, 1);
      const second = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/suspend`, { token: adminUser.accessToken, body: { review_notes: 'second suspend' } });
      assert.strictEqual(second.status, 409);
      assert.strictEqual((await getProfileNotifications(profileId)).length, 1);
      pass('Repeated suspension is rejected without duplicate notification');
    }

    // Reopening a pending profile is rejected
    {
      const u = await createAndSignInSupabaseUser(`phase2b-reopenpending-${suffix}@example.com`, 'Reopen Pending Artisan');
      createdUserIds.push(u.id);
      const profileId = await makePendingProfile(baseUrl, u.accessToken, suffix, 'ReopenPending').then((r) => r.profileId);
      const res = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/reopen`, { token: adminUser.accessToken, body: { review_notes: 'reopen pending' } });
      assert.strictEqual(res.status, 409);
      pass('Reopening a pending profile is rejected');
    }

    // Reopening an approved profile is rejected
    {
      const u = await createAndSignInSupabaseUser(`phase2b-reopenapproved-${suffix}@example.com`, 'Reopen Approved Artisan');
      createdUserIds.push(u.id);
      const profileId = await makePendingProfile(baseUrl, u.accessToken, suffix, 'ReopenApproved').then((r) => r.profileId);
      const approve = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/approve`, { token: adminUser.accessToken, body: { review_notes: 'approve first' } });
      assert.strictEqual(approve.status, 200);
      const reopen = await apiRequest(baseUrl, 'POST', `/api/v1/admin/artisans/verifications/${profileId}/reopen`, { token: adminUser.accessToken, body: { review_notes: 'reopen approved' } });
      assert.strictEqual(reopen.status, 409);
      pass('Reopening an approved profile is rejected');
    }

    // Non-admin access to signed document URLs
    {
      const res = await apiRequest(baseUrl, 'GET', `/api/v1/admin/artisans/verifications/${targetProfileId}`, { token: customerUser.accessToken });
      assert.strictEqual(res.status, 403);
      pass('Non-admin access to signed document URLs is rejected');
    }

    // Search input with SQL-like patterns
    {
      const res = await apiRequest(baseUrl, 'GET', '/api/v1/admin/artisans/verifications?search=%25%27%20OR%201%3D1%20--', { token: adminUser.accessToken });
      assert.strictEqual(res.status, 200);
      pass('Search input with SQL-like patterns is handled safely');
    }

    // Notification integration checks
    {
      // Approval creates exactly one artisan_verified notification for the right artisan.
      const targetNotifs = await getProfileNotifications(targetProfileId);
      assert.strictEqual(targetNotifs.length, 1, 'approval must create exactly one notification');
      const verifiedNotif = targetNotifs[0];
      assert.strictEqual(verifiedNotif.notification_type, 'artisan_verified');
      assert.strictEqual(verifiedNotif.recipient_user_id, targetUser.id);
      assert.strictEqual(verifiedNotif.related_entity_type, 'artisan_profile');
      assert.strictEqual(verifiedNotif.related_entity_id, targetProfileId);
      assert.strictEqual(verifiedNotif.metadata.artisan_profile_id, targetProfileId);
      assert.strictEqual(verifiedNotif.metadata.decision, 'approved');
      assert.deepStrictEqual(
        Object.keys(verifiedNotif.metadata).sort(),
        ['artisan_profile_id', 'decision', 'review_id', 'submission_round']
      );
      assert.strictEqual(
        await getOtherRecipientProfileNotificationCount(targetProfileId, targetUser.id),
        0,
        'only the target artisan may receive the verification notification'
      );
      const verifiedSerialized = JSON.stringify(verifiedNotif);
      assert.ok(!verifiedSerialized.includes('All documents verified'));
      assert.ok(!verifiedSerialized.includes('id.pdf'));
      assert.ok(!verifiedSerialized.includes('storage_path'));
      assert.ok(!verifiedSerialized.includes(adminUser.id));
      assert.ok(!verifiedSerialized.includes(adminUser.email));

      // Repeated same-status approval is rejected and creates no duplicate.
      const repeatApprove = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/artisans/verifications/${targetProfileId}/approve`,
        { token: adminUser.accessToken, body: { review_notes: 'repeat approve' } }
      );
      assert.strictEqual(repeatApprove.status, 409);
      assert.strictEqual((await getProfileNotifications(targetProfileId)).length, 1);

      // Rejection creates exactly one artisan_rejected notification.
      const rejectNotifs = await getProfileNotifications(rejectProfileId);
      assert.strictEqual(rejectNotifs.length, 1, 'rejection must create exactly one notification');
      assert.strictEqual(rejectNotifs[0].notification_type, 'artisan_rejected');
      assert.strictEqual(rejectNotifs[0].recipient_user_id, rejectUser.id);
      assert.strictEqual(rejectNotifs[0].metadata.decision, 'rejected');
      assert.strictEqual(await getOtherRecipientProfileNotificationCount(rejectProfileId, rejectUser.id), 0);
      const rejectSerialized = JSON.stringify(rejectNotifs[0]);
      assert.ok(!rejectSerialized.includes('Missing workshop photo'));
      assert.ok(!rejectSerialized.includes('photo unclear'));
      assert.ok(!rejectSerialized.includes('id expired'));
      assert.ok(!rejectSerialized.includes('id.pdf'));
      assert.deepStrictEqual(
        Object.keys(rejectNotifs[0].metadata).sort(),
        ['artisan_profile_id', 'decision', 'review_id', 'submission_round']
      );
      const repeatReject = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/artisans/verifications/${rejectProfileId}/reject`,
        { token: adminUser.accessToken, body: { review_notes: 'repeat reject', rejection_reasons: [] } }
      );
      assert.strictEqual(repeatReject.status, 409);
      assert.strictEqual((await getProfileNotifications(rejectProfileId)).length, 1);

      // Suspension creates exactly one artisan_suspended notification (after the prior approval).
      const suspendNotifs = await getProfileNotifications(suspendProfileId);
      assert.strictEqual(suspendNotifs.length, 2);
      assert.deepStrictEqual(
        suspendNotifs.map((n) => n.notification_type).sort(),
        ['artisan_suspended', 'artisan_verified']
      );
      const suspendedNotif = suspendNotifs.find((n) => n.notification_type === 'artisan_suspended')!;
      assert.strictEqual(suspendedNotif.recipient_user_id, suspendUser.id);
      assert.strictEqual(suspendedNotif.metadata.decision, 'suspended');
      assert.ok(!JSON.stringify(suspendedNotif).includes('Policy violation'));
      assert.ok(!JSON.stringify(suspendedNotif).includes('id.pdf'));
      assert.strictEqual(await getOtherRecipientProfileNotificationCount(suspendProfileId, suspendUser.id), 0);

      // Reopening creates no decision notification.
      const reopenRejNotifs = await getProfileNotifications(reopenRejProfileId);
      assert.strictEqual(reopenRejNotifs.length, 1);
      assert.strictEqual(reopenRejNotifs[0].notification_type, 'artisan_rejected');
      assert.strictEqual(reopenRejNotifs[0].recipient_user_id, reopenRejUser.id);
      const reopenSuspNotifs = await getProfileNotifications(reopenSuspProfileId);
      assert.strictEqual(reopenSuspNotifs.length, 2);
      assert.ok(reopenSuspNotifs.every((n) => n.notification_type !== 'system'));

      // Resubmission without a new decision creates no notification.
      const resubmitUser = await createAndSignInSupabaseUser(
        `phase2b-resubmit-${suffix}@example.com`,
        'Resubmit Artisan'
      );
      createdUserIds.push(resubmitUser.id);
      const { profileId: resubmitProfileId } = await makePendingProfile(
        baseUrl,
        resubmitUser.accessToken,
        suffix,
        'Resubmit'
      );
      const resubmitReject = await apiRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/artisans/verifications/${resubmitProfileId}/reject`,
        { token: adminUser.accessToken, body: { review_notes: 'reject before resubmit', rejection_reasons: ['blurred'] } }
      );
      assert.strictEqual(resubmitReject.status, 200);
      assert.strictEqual((await getProfileNotifications(resubmitProfileId)).length, 1);
      const resubmitUpload = await uploadDoc(
        baseUrl,
        resubmitUser.accessToken,
        { document_type: 'national_id' },
        { name: 'resubmit.pdf', type: 'application/pdf', data: tinyPdf }
      );
      assert.strictEqual(resubmitUpload.status, 201);
      const resubmitStatus = await directClient.query<{ verification_status: string }>(
        `SELECT verification_status FROM public.artisan_profiles WHERE id = $1`,
        [resubmitProfileId]
      );
      assert.strictEqual(resubmitStatus.rows[0].verification_status, 'pending');
      const resubmitNotifs = await getProfileNotifications(resubmitProfileId);
      assert.strictEqual(resubmitNotifs.length, 1, 'resubmission must not create a decision notification');
      assert.strictEqual(resubmitNotifs[0].notification_type, 'artisan_rejected');

      // Failed decisions create no notifications.
      for (const failedProfileId of [
        inactiveProfileId,
        incompleteProfileId,
        selfProfileId,
        rollbackProfileId,
      ]) {
        assert.strictEqual((await getProfileNotifications(failedProfileId)).length, 0);
      }

      // Concurrent decisions create one notification for the single successful decision.
      const concNotifs = await getProfileNotifications(concProfileId);
      assert.strictEqual(concNotifs.length, 1);
      assert.strictEqual(concNotifs[0].notification_type, 'artisan_verified');
      assert.strictEqual(concNotifs[0].recipient_user_id, concUser.id);

      // Notification access is scoped to the recipient artisan.
      const targetList = await apiRequest(baseUrl, 'GET', '/api/v1/notifications?limit=100', {
        token: targetUser.accessToken,
      });
      assert.strictEqual(targetList.status, 200);
      assert.ok(
        (targetList.json.data.notifications as Array<Record<string, any>>).some(
          (n) => n.id === verifiedNotif.id
        )
      );
      for (const token of [
        rejectUser.accessToken,
        customerUser.accessToken,
        adminUser.accessToken,
      ]) {
        const res = await apiRequest(baseUrl, 'GET', '/api/v1/notifications?limit=100', { token });
        assert.strictEqual(res.status, 200);
        assert.ok(
          !(res.json.data.notifications as Array<Record<string, any>>).some(
            (n) => n.id === verifiedNotif.id
          ),
          'other artisans, customers, and admins must not see this notification'
        );
      }
      const crossMarkRead = await apiRequest(
        baseUrl,
        'PATCH',
        `/api/v1/notifications/${verifiedNotif.id}/read`,
        { token: rejectUser.accessToken }
      );
      assert.strictEqual(crossMarkRead.status, 404);

      // Notification insertion failure must not roll back the successful decision.
      const notifyFailUser = await createAndSignInSupabaseUser(
        `phase2b-notifyfail-${suffix}@example.com`,
        'Notify Fail Artisan'
      );
      createdUserIds.push(notifyFailUser.id);
      const { profileId: notifyFailProfileId } = await makePendingProfile(
        baseUrl,
        notifyFailUser.accessToken,
        suffix,
        'NotifyFail'
      );
      const failTriggerName = `trg_test_fail_verif_notify_${suffix}`;
      const failFunctionName = `raise_test_fail_verif_notify_${suffix}`;
      await directClient.query(
        `CREATE OR REPLACE FUNCTION public.${failFunctionName}()
         RETURNS trigger
         LANGUAGE plpgsql
         AS $fn$
         BEGIN
           IF NEW.recipient_user_id = '${notifyFailUser.id}'::uuid THEN
             RAISE EXCEPTION 'Injected verification notification failure';
           END IF;
           RETURN NEW;
         END;
         $fn$`
      );
      await directClient.query(
        `CREATE TRIGGER ${failTriggerName}
         BEFORE INSERT ON public.notifications
         FOR EACH ROW
         EXECUTE FUNCTION public.${failFunctionName}()`
      );
      const capturedFailLogs: string[] = [];
      const origConsoleError = console.error;
      console.error = (...args: unknown[]) => {
        capturedFailLogs.push(
          args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
        );
      };
      let notifyFailRes: { status: number; json: any } | undefined;
      try {
        notifyFailRes = await apiRequest(
          baseUrl,
          'POST',
          `/api/v1/admin/artisans/verifications/${notifyFailProfileId}/approve`,
          { token: adminUser.accessToken, body: { review_notes: 'private review note for fail test' } }
        );
      } finally {
        console.error = origConsoleError;
        await directClient
          .query(`DROP TRIGGER IF EXISTS ${failTriggerName} ON public.notifications`)
          .catch(() => {});
        await directClient
          .query(`DROP FUNCTION IF EXISTS public.${failFunctionName}()`)
          .catch(() => {});
      }
      assert.ok(notifyFailRes);
      assert.strictEqual(notifyFailRes!.status, 200);
      assert.strictEqual(notifyFailRes!.json.data.profile.verification_status, 'approved');
      const failProfileStatus = await directClient.query<{ verification_status: string; user_id: string }>(
        `SELECT verification_status, user_id FROM public.artisan_profiles WHERE id = $1`,
        [notifyFailProfileId]
      );
      assert.strictEqual(failProfileStatus.rows[0].verification_status, 'approved');
      const failRole = await directClient.query<{ role: string }>(
        `SELECT role FROM public.users WHERE id = $1`,
        [failProfileStatus.rows[0].user_id]
      );
      assert.strictEqual(failRole.rows[0].role, 'artisan');
      const failReviewCount = await directClient.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM public.artisan_verification_reviews WHERE artisan_profile_id = $1`,
        [notifyFailProfileId]
      );
      assert.strictEqual(Number(failReviewCount.rows[0].c), 1);
      assert.strictEqual((await getProfileNotifications(notifyFailProfileId)).length, 0);
      const failLogsText = capturedFailLogs.join('\n');
      assert.ok(failLogsText.includes('Artisan verification notification failed (best-effort)'));
      assert.ok(failLogsText.includes(notifyFailProfileId));
      assert.ok(failLogsText.includes('notify_artisan_verification_decision'));
      assert.ok(failLogsText.includes('P0001'));
      assert.ok(!failLogsText.includes('private review note for fail test'));
      assert.ok(!failLogsText.includes('id.pdf'));
      assert.ok(!failLogsText.includes('storage_path'));

      pass('Artisan verification notification integration, security, and savepoint checks passed');
    }
    console.log('\\nAll Phase 2B Admin Artisan Verifications API tests passed cleanly!');
  } finally {
    const cleanupErrors: string[] = [];

    for (const userId of createdUserIds) {
      const pathsRes = await directClient.query<{ storage_path: string }>(
        `SELECT d.storage_path
         FROM public.artisan_verification_documents d
         JOIN public.artisan_profiles p ON p.id = d.artisan_profile_id
         WHERE p.user_id = $1`,
        [userId]
      ).catch(() => ({ rows: [] as { storage_path: string }[] }));
      for (const row of pathsRes.rows) {
        await fetch(`${env.SUPABASE_URL}/storage/v1/object/${'artisan-verification-documents'}/${row.storage_path}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
        }).catch(() => {});
      }
    }

    try {
      await directClient.query('BEGIN');
      await directClient.query(
        `DROP TRIGGER IF EXISTS trg_test_fail_verif_notify_${suffix} ON public.notifications`
      );
      await directClient.query(
        `DROP FUNCTION IF EXISTS public.raise_test_fail_verif_notify_${suffix}()`
      );
      if (createdUserIds.length > 0) {
        await directClient.query(
          'ALTER TABLE public.artisan_verification_reviews DISABLE TRIGGER trg_prevent_verification_review_mutation'
        );
        await directClient.query(
          `DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.artisan_verification_reviews
           WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[]))`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.artisan_verification_documents
           WHERE artisan_profile_id IN (SELECT id FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[]))
              OR uploaded_by = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.artisan_profiles WHERE user_id = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          `DELETE FROM public.users WHERE id = ANY($1::uuid[])`,
          [createdUserIds]
        );
        await directClient.query(
          'ALTER TABLE public.artisan_verification_reviews ENABLE TRIGGER trg_prevent_verification_review_mutation'
        );
      }
      const trigRes = await directClient.query<{ tgenabled: string }>(
        `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_prevent_verification_review_mutation'`
      );
      if (trigRes.rows.length === 0 || trigRes.rows[0].tgenabled !== 'O') {
        throw new Error(
          `Review trigger verification failed (tgenabled=${trigRes.rows[0]?.tgenabled ?? 'missing'}).`
        );
      }
      await directClient.query('COMMIT');
    } catch (err) {
      await directClient.query('ROLLBACK').catch(() => {});
      const message = err instanceof Error ? err.message : String(err);
      cleanupErrors.push(message);
      console.error('[CLEANUP ERROR]', message);
    }

    for (const userId of createdUserIds) {
      try {
        await deleteSupabaseUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        cleanupErrors.push(`delete auth user ${userId}: ${message}`);
        console.error('[CLEANUP ERROR]', message);
      }
    }

    await directClient.end().catch(() => {});
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (closePool) await pool.end().catch(() => {});

    if (cleanupErrors.length > 0) {
      throw new Error('Admin artisan verification test cleanup failed: ' + cleanupErrors.join('; '));
    }
  }
}

if (require.main === module) {
  runPhase2bAdminArtisanVerificationsTests(true).catch((err) => {
    console.error('Phase 2B Admin Artisan Verifications API test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}