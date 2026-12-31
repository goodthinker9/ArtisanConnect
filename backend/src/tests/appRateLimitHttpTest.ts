import assert from 'assert';
import http from 'node:http';

// Configure deterministic small limits BEFORE importing app/env so the module
// picks up test thresholds without modifying any .env files.
process.env.RATE_LIMIT_ENABLED = 'true';
process.env.RATE_LIMIT_WINDOW_MS = '60000';
process.env.RATE_LIMIT_GENERAL_MAX = '2';
process.env.RATE_LIMIT_AUTH_MAX = '2';
process.env.RATE_LIMIT_MUTATION_MAX = '2';
process.env.RATE_LIMIT_WEBHOOK_MAX = '2';
process.env.TRUST_PROXY = '0';

async function hit(
  baseUrl: string,
  path: string,
  method = 'GET',
  headers: Record<string, string> = {}
) {
  const res = await fetch(`${baseUrl}${path}`, { method, headers });
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // leave raw
  }
  return {
    status: res.status,
    limit: res.headers.get('ratelimit-limit'),
    remaining: res.headers.get('ratelimit-remaining'),
    reset: res.headers.get('ratelimit-reset'),
    retryAfter: res.headers.get('retry-after'),
    body,
  };
}

async function main(): Promise<void> {
  const { createApp } = await import('../app.js');
  const app = createApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Exhaust the general limiter on ordinary API routes (max 2).
    const g1 = await hit(baseUrl, '/api/v1/unknown-ordinary');
    assert.strictEqual(g1.status, 404);
    assert.strictEqual(g1.limit, '2');
    assert.strictEqual(g1.remaining, '1');

    const g2 = await hit(baseUrl, '/api/v1/auth-other'); // must NOT be exempt by /auth prefix
    assert.strictEqual(g2.status, 404);
    assert.strictEqual(g2.limit, '2');
    assert.strictEqual(g2.remaining, '0');

    const g3 = await hit(baseUrl, '/api/v1/unknown-ordinary');
    assert.strictEqual(g3.status, 429);
    assert.strictEqual(g3.limit, '2');
    assert.strictEqual(g3.remaining, '0');
    assert.ok(g3.retryAfter && Number(g3.retryAfter) >= 1);
    assert.strictEqual(g3.body?.error?.code, 'RATE_LIMIT_EXCEEDED');

    // 2. Webhook requests remain unblocked by the exhausted general limiter and use their own bucket.
    const w1 = await hit(baseUrl, '/api/v1/webhooks/nonexistent', 'POST');
    assert.strictEqual(w1.status, 404);
    assert.strictEqual(w1.limit, '2');
    assert.strictEqual(w1.remaining, '1');

    const w2 = await hit(baseUrl, '/api/v1/webhooks/nonexistent', 'POST');
    assert.strictEqual(w2.status, 404);
    assert.strictEqual(w2.limit, '2');
    assert.strictEqual(w2.remaining, '0');

    const w3 = await hit(baseUrl, '/api/v1/webhooks/nonexistent', 'POST');
    assert.strictEqual(w3.status, 429);
    assert.strictEqual(w3.limit, '2');
    assert.strictEqual(w3.remaining, '0');
    assert.ok(w3.retryAfter && Number(w3.retryAfter) >= 1);
    assert.strictEqual(w3.body?.error?.code, 'RATE_LIMIT_EXCEEDED');

    // 3. Auth requests remain unblocked by exhausted general/webhook limiters, use their own bucket,
    //    and ignore spoofed X-Forwarded-For headers when TRUST_PROXY=0.
    const a1 = await hit(baseUrl, '/api/v1/auth/nonexistent', 'POST', {
      'X-Forwarded-For': '1.1.1.1',
    });
    assert.strictEqual(a1.status, 404);
    assert.strictEqual(a1.limit, '2');
    assert.strictEqual(a1.remaining, '1');

    const a2 = await hit(baseUrl, '/api/v1/auth/nonexistent', 'POST', {
      'X-Forwarded-For': '2.2.2.2',
    });
    assert.strictEqual(a2.status, 404);
    assert.strictEqual(a2.limit, '2');
    assert.strictEqual(a2.remaining, '0');

    const a3 = await hit(baseUrl, '/api/v1/auth/nonexistent', 'POST', {
      'X-Forwarded-For': '3.3.3.3',
    });
    assert.strictEqual(a3.status, 429);
    assert.strictEqual(a3.limit, '2');
    assert.strictEqual(a3.remaining, '0');
    assert.ok(a3.retryAfter && Number(a3.retryAfter) >= 1);
    assert.strictEqual(a3.body?.error?.code, 'RATE_LIMIT_EXCEEDED');

    // 4. /health remains completely exempt (never returns 429 or RateLimit-* headers).
    const h1 = await hit(baseUrl, '/health');
    assert.notStrictEqual(h1.status, 429);
    assert.strictEqual(h1.limit, null);
    assert.strictEqual(h1.remaining, null);

    console.log('All app HTTP rate-limit regression tests passed cleanly.');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('App HTTP rate-limit test suite failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
