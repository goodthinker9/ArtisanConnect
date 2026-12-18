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

async function uploadDoc(
  baseUrl: string,
  token: string,
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer }
): Promise<{ status: number; json: Record<string, any> }> {
  const { body, contentType } = buildMultipart(fields, file);
  const resp = await fetch(`${baseUrl}/api/v1/artisans/me/documents`, {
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

export async function runPhase2bArtisanDocumentsTests(
  closePool = false
): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const directClient = createDirectClient();
  const uploadedPaths: string[] = [];
  let server: http.Server | null = null;

  const pass = (label: string) => console.log(`[PASS] ${label}`);

  const tinyPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF', 'utf8');
  const tinyPng = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c6360000000020001e221bc330000000049454e44ae426082',
    'hex'
  );

  try {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    await directClient.connect();

    // Unauthenticated upload rejected
    const unauth = await uploadDoc(baseUrl, '', {
      document_type: 'national_id',
    }, { name: 'a.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(unauth.status, 401);
    pass('Unauthenticated document upload returns 401');

    const customerA = await createAndSignInSupabaseUser(
      `phase2b-doc-a-${suffix}@example.com`,
      'Doc Customer A'
    );
    createdUserIds.push(customerA.id);

    const customerB = await createAndSignInSupabaseUser(
      `phase2b-doc-b-${suffix}@example.com`,
      'Doc Customer B'
    );
    createdUserIds.push(customerB.id);

    // Create artisan profiles
    const createA = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerA.accessToken,
      body: {
        business_name: 'Doc Artisan A',
        slug: `doc-artisan-a-${suffix}`,
        craft_specialty: 'Weaving',
        region: 'Addis Ababa',
        city: 'Bole',
      },
    });
    assert.strictEqual(createA.status, 201);

    const createB = await apiRequest(baseUrl, 'POST', '/api/v1/artisans/me', {
      token: customerB.accessToken,
      body: {
        business_name: 'Doc Artisan B',
        slug: `doc-artisan-b-${suffix}`,
        craft_specialty: 'Pottery',
        region: 'Oromia',
        city: 'Adama',
      },
    });
    assert.strictEqual(createB.status, 201);

    // User without profile
    const noProfileUser = await createAndSignInSupabaseUser(
      `phase2b-doc-noprof-${suffix}@example.com`,
      'No Profile'
    );
    createdUserIds.push(noProfileUser.id);

    const noProfileUpload = await uploadDoc(baseUrl, noProfileUser.accessToken, {
      document_type: 'national_id',
    }, { name: 'a.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(noProfileUpload.status, 404);
    assert.strictEqual(noProfileUpload.json.error?.code, 'ARTISAN_PROFILE_NOT_FOUND');
    pass('Upload without artisan profile returns 404');

    // Missing file
    const missingFile = await fetch(`${baseUrl}/api/v1/artisans/me/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerA.accessToken}`,
        'Content-Type': 'multipart/form-data; boundary=----x',
      },
      body: '------x--\r\n',
    });
    const missingFileJson = (await missingFile.json()) as Record<string, any>;
    assert.strictEqual(missingFile.status, 400);
    pass('Missing file returns 400');

    // Invalid document type
    const invalidType = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'passport',
    }, { name: 'a.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(invalidType.status, 400);
    pass('Invalid document type returns 400');

    // Unsupported MIME type
    const unsupportedMime = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'national_id',
    }, { name: 'a.txt', type: 'text/plain', data: Buffer.from('hello') });
    assert.strictEqual(unsupportedMime.status, 400);
    pass('Unsupported MIME type returns 400');

    // Empty file
    const emptyFile = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'national_id',
    }, { name: 'empty.pdf', type: 'application/pdf', data: Buffer.alloc(0) });
    assert.strictEqual(emptyFile.status, 400);
    pass('Empty file returns 400');

    // MIME/signature mismatch
    const mismatch = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'national_id',
    }, { name: 'fake.pdf', type: 'application/pdf', data: tinyPng });
    assert.strictEqual(mismatch.status, 400);
    pass('MIME/signature mismatch returns 400');

    // Extra file rejection: send two files
    const boundary = `----B${crypto.randomBytes(4).toString('hex')}`;
    const extraBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="document_type"\r\n\r\nnational_id\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      tinyPdf,
      Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="b.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      tinyPdf,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const extraRes = await fetch(`${baseUrl}/api/v1/artisans/me/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerA.accessToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: extraBody as unknown as BodyInit,
    });
    const extraJson = (await extraRes.json()) as Record<string, any>;
    assert.strictEqual(extraRes.status, 400);
    pass('Extra file rejection returns 400');

    // Oversized file (>10MB) - simulate via declared size? Use 11MB buffer (memory heavy but ok)
    const big = Buffer.alloc(11 * 1024 * 1024, 0x25);
    big[0] = 0x25; big[1] = 0x50; big[2] = 0x44; big[3] = 0x46;
    const oversized = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'national_id',
    }, { name: 'big.pdf', type: 'application/pdf', data: big });
    assert.strictEqual(oversized.status, 400);
    pass('Oversized file returns 400');

    // Successful valid upload
    const validUpload = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'national_id',
      notes: 'My ID',
    }, { name: 'id.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(validUpload.status, 201);
    const docAId = validUpload.json.data.document.id as string;
    assert.strictEqual(validUpload.json.data.document.document_type, 'national_id');
    assert.strictEqual(validUpload.json.data.document.document_status, 'submitted');
    assert.strictEqual(validUpload.json.data.document.storage_bucket, 'artisan-verification-documents');
    assert.ok(validUpload.json.data.document.storage_path.startsWith(`${customerA.id}/`));
    uploadedPaths.push(validUpload.json.data.document.storage_path);
    pass('Valid document upload returns 201 with metadata');

    // GET list
    const listA = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/documents', {
      token: customerA.accessToken,
    });
    assert.strictEqual(listA.status, 200);
    assert.ok(Array.isArray(listA.json.data.documents));
    assert.ok(listA.json.data.documents.length >= 1);
    assert.strictEqual(listA.json.data.documents[0].id, docAId);
    pass('List documents returns own documents');

    // GET by id
    const getA = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/documents/${docAId}`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(getA.status, 200);
    assert.strictEqual(getA.json.data.document.id, docAId);
    pass('Get document by id returns metadata');

    // Download
    const downloadA = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/documents/${docAId}/download`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(downloadA.status, 200);
    assert.ok(typeof downloadA.json.data.signed_url === 'string');
    assert.strictEqual(downloadA.json.data.expires_in, 60);
    // Verify signed URL works
    const signedFetch = await fetch(downloadA.json.data.signed_url);
    assert.strictEqual(signedFetch.status, 200);
    pass('Download returns working signed URL with 60s expiry');

    // Cross-user metadata access
    const crossGet = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/documents/${docAId}`, {
      token: customerB.accessToken,
    });
    assert.strictEqual(crossGet.status, 404);
    pass('Cross-user document access returns 404');

    // Cross-user download access
    const crossDownload = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/documents/${docAId}/download`, {
      token: customerB.accessToken,
    });
    assert.strictEqual(crossDownload.status, 404);
    pass('Cross-user download returns 404');

    // Missing document
    const missing = await apiRequest(baseUrl, 'GET', `/api/v1/artisans/me/documents/00000000-0000-0000-0000-000000000000`, {
      token: customerA.accessToken,
    });
    assert.strictEqual(missing.status, 404);
    pass('Missing document returns 404');

    // Pagination
    // Upload a second doc
    const validUpload2 = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'business_license',
    }, { name: 'license.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(validUpload2.status, 201);
    uploadedPaths.push(validUpload2.json.data.document.storage_path);

    const page1 = await apiRequest(baseUrl, 'GET', '/api/v1/artisans/me/documents?page=1&limit=1', {
      token: customerA.accessToken,
    });
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page1.json.data.documents.length, 1);
    assert.strictEqual(page1.json.data.pagination.total, 2);
    assert.strictEqual(page1.json.data.pagination.total_pages, 2);
    pass('Pagination works');

    // Unsafe filename: path traversal in filename
    const unsafe = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'other',
    }, { name: '../evil.pdf', type: 'application/pdf', data: tinyPdf });
    // Should still succeed but sanitized path; filename sanitized. Check no traversal in path.
    if (unsafe.status === 201) {
      assert.ok(!unsafe.json.data.document.storage_path.includes('..'));
      uploadedPaths.push(unsafe.json.data.document.storage_path);
    }
    pass('Unsafe filename handled without traversal');

    // Submission round: upload for B (not_submitted) then check round 1
    const bUpload = await uploadDoc(baseUrl, customerB.accessToken, {
      document_type: 'national_id',
    }, { name: 'b.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(bUpload.status, 201);
    assert.strictEqual(bUpload.json.data.document.submission_round, 1);
    uploadedPaths.push(bUpload.json.data.document.storage_path);
    pass('First submission uses round 1');

    // Concurrent uploads share same round
    const [c1, c2] = await Promise.all([
      uploadDoc(baseUrl, customerA.accessToken, { document_type: 'craft_certificate' }, { name: 'c1.pdf', type: 'application/pdf', data: tinyPdf }),
      uploadDoc(baseUrl, customerA.accessToken, { document_type: 'workshop_photo' }, { name: 'c2.pdf', type: 'application/pdf', data: tinyPdf }),
    ]);
    assert.strictEqual(c1.status, 201);
    assert.strictEqual(c2.status, 201);
    assert.strictEqual(c1.json.data.document.submission_round, c2.json.data.document.submission_round);
    uploadedPaths.push(c1.json.data.document.storage_path);
    uploadedPaths.push(c2.json.data.document.storage_path);
    pass('Concurrent uploads share the same submission round');

    // Notes too long
    const longNotes = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'other',
      notes: 'x'.repeat(501),
    }, { name: 'n.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(longNotes.status, 400);
    pass('Oversized notes returns 400');

    // User without profile already tested.

    // Rejected profile gets a new submission round
    await directClient.query(
      `UPDATE public.artisan_profiles SET verification_status = 'rejected' WHERE user_id = $1`,
      [customerB.id]
    );
    const rejectedRoundUpload = await uploadDoc(baseUrl, customerB.accessToken, {
      document_type: 'national_id',
    }, { name: 'rejected.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(rejectedRoundUpload.status, 201);
    assert.strictEqual(rejectedRoundUpload.json.data.document.submission_round, 2);
    uploadedPaths.push(rejectedRoundUpload.json.data.document.storage_path);
    pass('Rejected profile upload uses a new submission round');

    // Exactly 10 MB accepted
    const tenMb = Buffer.alloc(10 * 1024 * 1024);
    tenMb[0] = 0x25; tenMb[1] = 0x50; tenMb[2] = 0x44; tenMb[3] = 0x46;
    const tenMbUpload = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'other',
    }, { name: 'tenmb.pdf', type: 'application/pdf', data: tenMb });
    assert.strictEqual(tenMbUpload.status, 201);
    uploadedPaths.push(tenMbUpload.json.data.document.storage_path);
    pass('Exactly 10 MB file is accepted');

    // Malformed multipart request
    const malformedMultipart = await fetch(`${baseUrl}/api/v1/artisans/me/documents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerA.accessToken}`,
        'Content-Type': 'multipart/form-data; boundary=----bad',
      },
      body: 'not a valid multipart body',
    });
    const malformedJson = (await malformedMultipart.json()) as Record<string, any>;
    assert.strictEqual(malformedMultipart.status, 400);
    pass('Malformed multipart request returns 400');

    // Oversized text field
    const oversizedField = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'other',
      notes: 'x'.repeat(2000),
    }, { name: 'field.pdf', type: 'application/pdf', data: tinyPdf });
    assert.strictEqual(oversizedField.status, 400);
    pass('Oversized text field returns 400');

    // Storage upload failure (mocked fetch)
    const originalFetch = global.fetch;
    const countBefore = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM public.artisan_verification_documents WHERE uploaded_by = $1`,
      [customerA.id]
    );
    const beforeCount = Number(countBefore.rows[0].c);
    global.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (typeof url === 'string' && url.includes('/storage/v1/object/artisan-verification-documents/') && init?.method === 'POST') {
        return new Response('storage down', { status: 500 });
      }
      return originalFetch(input, init);
    }) as any;
    const storageFail = await uploadDoc(baseUrl, customerA.accessToken, {
      document_type: 'other',
    }, { name: 'storagefail.pdf', type: 'application/pdf', data: tinyPdf });
    global.fetch = originalFetch;
    assert.strictEqual(storageFail.status, 502);
    assert.strictEqual(storageFail.json.error?.code, 'STORAGE_UPLOAD_FAILED');
    const countAfter = await directClient.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM public.artisan_verification_documents WHERE uploaded_by = $1`,
      [customerA.id]
    );
    assert.strictEqual(Number(countAfter.rows[0].c), beforeCount);
    pass('Storage upload failure returns 502 and inserts no metadata (mocked fetch)');

    // Database insert failure after successful Storage upload triggers cleanup (mocked DB)
    {
      const fetchCalls: { method: string; url: string }[] = [];
      const originalFetch = global.fetch;
      global.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init?.method ?? 'GET').toUpperCase();
        fetchCalls.push({ method, url });
        return originalFetch(input, init);
      }) as any;

      let throwOnInsert = true;
      const originalConnect = pool.connect.bind(pool);
      pool.connect = (async () => {
        const client = await originalConnect();
        const originalQuery = client.query.bind(client);
        client.query = (async (sql: any, params?: any) => {
          if (throwOnInsert && typeof sql === 'string' && sql.includes('INSERT INTO public.artisan_verification_documents')) {
            throw new Error('simulated raw db error detail');
          }
          return originalQuery(sql, params);
        }) as any;
        return client;
      }) as any;

      let dbInsertStatus = 0;
      let dbInsertCode: string | undefined;
      let deleteAttempted = false;
      let uploadedObjectPath: string | null = null;
      try {
        const dbFail = await uploadDoc(baseUrl, customerA.accessToken, {
          document_type: 'other',
        }, { name: 'dbfail.pdf', type: 'application/pdf', data: tinyPdf });
        dbInsertStatus = dbFail.status;
        dbInsertCode = dbFail.json.error?.code;
        const postCall = fetchCalls.find((c) => c.method === 'POST' && c.url.includes('/storage/v1/object/artisan-verification-documents/'));
        uploadedObjectPath = postCall ? postCall.url.split('/storage/v1/object/artisan-verification-documents/')[1] : null;
        deleteAttempted = fetchCalls.some((c) =>
          c.method === 'DELETE' &&
          uploadedObjectPath !== null &&
          c.url.includes(uploadedObjectPath)
        );
      } finally {
        throwOnInsert = false;
        pool.connect = originalConnect as any;
        global.fetch = originalFetch;
      }
      assert.strictEqual(dbInsertStatus, 500);
      assert.strictEqual(dbInsertCode, 'DATABASE_ERROR');
      assert.ok(deleteAttempted, 'Storage deletion was not attempted after DB insert failure');
      pass('Database insert failure triggers Storage cleanup (mocked DB)');
    }

    // Storage deletion failure is logged safely (mocked DB + fetch)
    {
      const fetchCalls: { method: string; url: string }[] = [];
      const originalFetch = global.fetch;
      const originalConsoleError = console.error;
      const errorLogs: any[] = [];
      console.error = (...args: any[]) => {
        errorLogs.push(args);
      };

      global.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init?.method ?? 'GET').toUpperCase();
        fetchCalls.push({ method, url });
        if (method === 'DELETE' && url.includes('/storage/v1/object/artisan-verification-documents/')) {
          return new Response('delete failed', { status: 500 });
        }
        return originalFetch(input, init);
      }) as any;

      let throwOnInsert = true;
      const originalConnect = pool.connect.bind(pool);
      pool.connect = (async () => {
        const client = await originalConnect();
        const originalQuery = client.query.bind(client);
        client.query = (async (sql: any, params?: any) => {
          if (throwOnInsert && typeof sql === 'string' && sql.includes('INSERT INTO public.artisan_verification_documents')) {
            throw new Error('simulated raw db error detail');
          }
          return originalQuery(sql, params);
        }) as any;
        return client;
      }) as any;

      let status = 0;
      let code: string | undefined;
      try {
        const res = await uploadDoc(baseUrl, customerA.accessToken, {
          document_type: 'other',
        }, { name: 'deletefail.pdf', type: 'application/pdf', data: tinyPdf });
        status = res.status;
        code = res.json.error?.code;
      } finally {
        throwOnInsert = false;
        pool.connect = originalConnect as any;
        global.fetch = originalFetch;
        console.error = originalConsoleError;
      }
      assert.strictEqual(status, 500);
      assert.strictEqual(code, 'DATABASE_ERROR');
      // Cleanup failure was logged with object path and status, not raw DB details.
      const cleanupLog = errorLogs.find((e) =>
        String(e?.[0] ?? '').includes('Storage cleanup failed')
      );
      assert.ok(cleanupLog, 'Storage cleanup failure was not logged');
      const cleanupText = JSON.stringify(cleanupLog);
      assert.ok(cleanupText.includes('status 500') || cleanupText.includes('500'), 'Cleanup log missing status');
      // Raw DB error message must not be logged.
      const allLogs = JSON.stringify(errorLogs);
      assert.ok(!allLogs.includes('simulated raw db error detail'), 'Raw DB error detail was logged');
      // No secrets in logs.
      assert.ok(!allLogs.includes(env.SUPABASE_SECRET_KEY), 'Secret key leaked in logs');
      pass('Storage deletion failure logged safely with generic API response (mocked DB + fetch)');
    }

    console.log('\nAll Phase 2B Artisan Documents API tests passed cleanly!');
  } finally {
    // Cleanup storage objects
    for (const p of uploadedPaths) {
      await fetch(`${env.SUPABASE_URL}/storage/v1/object/${'artisan-verification-documents'}/${p}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
      }).catch(() => {});
    }
    for (const userId of createdUserIds) {
      await directClient
        .query('DELETE FROM public.artisan_verification_documents WHERE uploaded_by = $1', [userId])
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
  runPhase2bArtisanDocumentsTests(true).catch((err) => {
    console.error('Phase 2B Artisan Documents API test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}