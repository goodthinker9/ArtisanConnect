import assert from 'assert';
import type { Request, Response } from 'express';

import { createRateLimiter } from '../middleware/rateLimit';
import { AppError } from '../utils/errors';

function makeReq(overrides: Partial<Request> = {}): Request {
  return {
    ip: '203.0.113.10',
    method: 'GET',
    path: '/api/v1/products',
    socket: { remoteAddress: '203.0.113.10' },
    ...overrides,
  } as unknown as Request;
}

function makeRes(): { res: Response; headers: Record<string, string> } {
  const headers: Record<string, string> = {};
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = String(value);
    },
  } as unknown as Response;
  return { res, headers };
}

function invoke(
  limiter: ReturnType<typeof createRateLimiter>,
  req: Request
): { error: unknown; headers: Record<string, string> } {
  const { res, headers } = makeRes();
  let captured: unknown = null;
  limiter(req, res, (err?: unknown) => {
    captured = err ?? null;
  });
  return { error: captured, headers };
}

async function main(): Promise<void> {
  // Enforces max requests per window and returns 429 RATE_LIMIT_EXCEEDED with headers.
  {
    let clock = 10_000;
    const limiter = createRateLimiter({
      name: 'auth',
      windowMs: 60_000,
      max: 2,
      now: () => clock,
    });

    const first = invoke(limiter, makeReq());
    assert.strictEqual(first.error, null);
    assert.strictEqual(first.headers['RateLimit-Limit'], '2');
    assert.strictEqual(first.headers['RateLimit-Remaining'], '1');

    const second = invoke(limiter, makeReq());
    assert.strictEqual(second.error, null);
    assert.strictEqual(second.headers['RateLimit-Remaining'], '0');

    const third = invoke(limiter, makeReq());
    assert.ok(third.error instanceof AppError);
    assert.strictEqual((third.error as AppError).statusCode, 429);
    assert.strictEqual((third.error as AppError).code, 'RATE_LIMIT_EXCEEDED');
    assert.strictEqual(third.headers['Retry-After'], '60');

    // Window expiry resets counter cleanly.
    clock += 60_001;
    const afterReset = invoke(limiter, makeReq());
    assert.strictEqual(afterReset.error, null);
    assert.strictEqual(afterReset.headers['RateLimit-Remaining'], '1');
  }

  // Separates limits by bucket name so webhooks are independent of general/auth traffic.
  {
    const auth = createRateLimiter({ name: 'auth', windowMs: 60_000, max: 1 });
    const webhook = createRateLimiter({ name: 'webhook', windowMs: 60_000, max: 1 });

    assert.strictEqual(invoke(auth, makeReq()).error, null);
    assert.ok(invoke(auth, makeReq()).error instanceof AppError);
    assert.strictEqual(invoke(webhook, makeReq()).error, null);
  }

  // Respects skip exemptions (e.g. /health and GET on mutation limiters).
  {
    const mutation = createRateLimiter({
      name: 'mutation',
      windowMs: 60_000,
      max: 1,
      skip: (req) => req.method === 'GET' || req.path === '/health',
    });

    assert.strictEqual(invoke(mutation, makeReq({ method: 'GET' })).error, null);
    assert.strictEqual(invoke(mutation, makeReq({ method: 'GET' })).error, null);
    assert.strictEqual(invoke(mutation, makeReq({ path: '/health', method: 'POST' })).error, null);
    assert.strictEqual(invoke(mutation, makeReq({ method: 'POST' })).error, null);
    assert.ok(invoke(mutation, makeReq({ method: 'POST' })).error instanceof AppError);
  }

  // Isolates buckets by req.ip (does not inspect raw untrusted X-Forwarded-For directly).
  {
    const limiter = createRateLimiter({ name: 'ip', windowMs: 60_000, max: 1 });
    const spoofed = makeReq({
      ip: '198.51.100.5',
      headers: { 'x-forwarded-for': '1.2.3.4' },
    });
    const spoofed2 = makeReq({
      ip: '198.51.100.5',
      headers: { 'x-forwarded-for': '5.6.7.8' },
    });
    const differentIp = makeReq({ ip: '198.51.100.99' });

    assert.strictEqual(invoke(limiter, spoofed).error, null);
    assert.ok(invoke(limiter, spoofed2).error instanceof AppError);
    assert.strictEqual(invoke(limiter, differentIp).error, null);
  }

  console.log('All rate limit tests passed cleanly.');
}

main().catch((err) => {
  console.error('Rate limit test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
