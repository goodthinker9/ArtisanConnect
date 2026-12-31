import assert from 'assert';

import {
  createExpoPushClient,
  isExpoPushToken,
  validateExpoPushMessage,
  EXPO_PUSH_MAX_MESSAGE_BYTES,
  EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE,
  EXPO_PUSH_RECEIPTS_URL,
} from '../modules/notifications/expoPush.client';

async function main(): Promise<void> {
  const validToken = 'ExponentPushToken[abc123]';
  const invalidToken = 'not-a-token';

  assert.strictEqual(isExpoPushToken(validToken), true);
  assert.strictEqual(isExpoPushToken(invalidToken), false);
  assert.strictEqual(isExpoPushToken('ExpoPushToken[abc123]'), true);

  const validMessage = { to: validToken, title: 'Hello', body: 'World', data: { id: '1' } };
  validateExpoPushMessage(validMessage);

  assert.throws(
    () => validateExpoPushMessage({ to: invalidToken, title: 'Hello', body: 'World' } as any),
    (err: any) => err?.code === 'INVALID_EXPO_PUSH_TOKEN'
  );

  const oversized = {
    to: validToken,
    data: { filler: 'x'.repeat(EXPO_PUSH_MAX_MESSAGE_BYTES) },
  };
  assert.throws(
    () => validateExpoPushMessage(oversized as any),
    (err: any) => err?.code === 'EXPO_PUSH_MESSAGE_TOO_BIG'
  );

  // Successful tickets.
  {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          data: [{ status: 'ok', id: 'ticket-1' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    const result = await client.sendMessages([validMessage]);
    assert.strictEqual(result.tickets.length, 1);
    assert.strictEqual(result.tickets[0].status, 'ok');
    assert.strictEqual(result.tickets[0].id, 'ticket-1');
  }

  // Ticket-level error.
  {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          data: [{ status: 'error', message: 'bad token', details: { error: 'DeviceNotRegistered' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    const result = await client.sendMessages([validMessage]);
    assert.strictEqual(result.tickets[0].status, 'error');
    assert.strictEqual(result.tickets[0].details?.error, 'DeviceNotRegistered');
  }

  // HTTP 429.
  {
    const mockFetch = async () =>
      new Response(JSON.stringify({ errors: [{ code: 'TOO_MANY_REQUESTS', message: 'slow down' }] }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    await assert.rejects(
      () => client.sendMessages([validMessage]),
      (err: any) => err?.code === 'EXPO_PUSH_HTTP_ERROR' && err?.statusCode === 429
    );
  }

  // HTTP 5xx.
  {
    const mockFetch = async () =>
      new Response(JSON.stringify({ errors: [{ code: 'SERVER_ERROR', message: 'boom' }] }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    await assert.rejects(
      () => client.sendMessages([validMessage]),
      (err: any) => err?.code === 'EXPO_PUSH_HTTP_ERROR' && err?.statusCode === 500
    );
  }

  // Malformed JSON.
  {
    const mockFetch = async () =>
      new Response('{not json', { status: 200, headers: { 'Content-Type': 'application/json' } });

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    await assert.rejects(
      () => client.sendMessages([validMessage]),
      (err: any) => err?.code === 'EXPO_PUSH_MALFORMED_RESPONSE'
    );
  }

  // Unexpected response shape.
  {
    const mockFetch = async () =>
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    await assert.rejects(
      () => client.sendMessages([validMessage]),
      (err: any) => err?.code === 'EXPO_PUSH_MALFORMED_RESPONSE'
    );
  }

  // Timeout.
  {
    const mockFetch = async (_input: any, init: any): Promise<Response> =>
      new Promise((_resolve, reject) => {
        const onAbort = () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        };
        if (init?.signal?.aborted) {
          onAbort();
          return;
        }
        init?.signal?.addEventListener('abort', onAbort, { once: true });
      });

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 20 });
    await assert.rejects(
      () => client.sendMessages([validMessage]),
      (err: any) => err?.code === 'EXPO_PUSH_TIMEOUT'
    );
  }

  // Network error.
  {
    const mockFetch = async () => {
      throw new Error('network down');
    };

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    await assert.rejects(
      () => client.sendMessages([validMessage]),
      (err: any) => err?.code === 'EXPO_PUSH_NETWORK_ERROR'
    );
  }

  // Access token header.
  {
    let seenAuth: string | undefined;
    const mockFetch = async (_input: any, init: any) => {
      seenAuth = (init?.headers as Record<string, string>)?.Authorization;
      return new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket-auth' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createExpoPushClient({
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      accessToken: 'secret-token',
    });
    await client.sendMessages([validMessage]);
    assert.strictEqual(seenAuth, 'Bearer secret-token');

    let seenAuth2: string | undefined;
    const mockFetch2 = async (_input: any, init: any) => {
      seenAuth2 = (init?.headers as Record<string, string>)?.Authorization;
      return new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket-no-auth' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const client2 = createExpoPushClient({ fetchImpl: mockFetch2, timeoutMs: 1000 });
    await client2.sendMessages([validMessage]);
    assert.strictEqual(seenAuth2, undefined);
  }

  // Endpoint override.
  {
    let seenUrl: string | undefined;
    const mockFetch = async (input: any) => {
      seenUrl = typeof input === 'string' ? input : input.toString();
      return new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket-url' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createExpoPushClient({
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      endpoint: 'https://example.test/push',
    });
    await client.sendMessages([validMessage]);
    assert.strictEqual(seenUrl, 'https://example.test/push');
  }

  // Batch splitting above 100.
  {
    const messages = Array.from({ length: 101 }, (_, index) => ({
      to: validToken,
      title: `Title ${index}`,
      body: 'Body',
    }));
    let calls = 0;
    const seenSizes: number[] = [];
    const mockFetch = async (_input: any, init: any) => {
      calls += 1;
      const parsed = JSON.parse(String(init?.body ?? '[]'));
      seenSizes.push(Array.isArray(parsed) ? parsed.length : 1);
      return new Response(
        JSON.stringify({
          data: Array.from({ length: seenSizes[seenSizes.length - 1] }, (_, i) => ({
            status: 'ok',
            id: `ticket-${calls}-${i}`,
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    const result = await client.sendMessages(messages);
    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(seenSizes, [100, 1]);
    assert.strictEqual(result.tickets.length, 101);
  }

  // Second chunk failure does not return first chunk tickets.
  {
    const messages = Array.from({ length: 101 }, (_, index) => ({
      to: validToken,
      title: `Title ${index}`,
      body: 'Body',
    }));
    let calls = 0;
    const mockFetch = async (_input: any, init: any): Promise<Response> => {
      calls += 1;
      if (calls === 1) {
        const parsed = JSON.parse(String(init?.body ?? '[]'));
        return new Response(
          JSON.stringify({
            data: Array.from({ length: parsed.length }, (_, i) => ({
              status: 'ok',
              id: `ticket-${i}`,
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ errors: [{ code: 'SERVER_ERROR', message: 'boom' }] }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    await assert.rejects(
      () => client.sendMessages(messages),
      (err: any) => err?.code === 'EXPO_PUSH_HTTP_ERROR' && err?.statusCode === 500
    );
    assert.strictEqual(calls, 2);
  }

  // Receipt polling: success, error, missing IDs, auth header.
  {
    let seenUrl = '';
    let seenAuth = '';
    const mockFetch = async (input: any, init: any) => {
      seenUrl = String(input);
      seenAuth = String(init?.headers?.Authorization ?? '');
      return new Response(
        JSON.stringify({
          data: {
            'ticket-ok': { status: 'ok' },
            'ticket-err': {
              status: 'error',
              message: 'not registered',
              details: { error: 'DeviceNotRegistered' },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const client = createExpoPushClient({
      accessToken: 'secret-token',
      fetchImpl: mockFetch,
      timeoutMs: 1000,
    });
    const result = await client.getReceipts(['ticket-ok', 'ticket-err', 'ticket-missing', 'ticket-ok']);
    assert.strictEqual(seenUrl, EXPO_PUSH_RECEIPTS_URL);
    assert.strictEqual(seenAuth, 'Bearer secret-token');
    assert.strictEqual(result.receipts['ticket-ok'].status, 'ok');
    assert.strictEqual(result.receipts['ticket-err'].details?.error, 'DeviceNotRegistered');
    assert.strictEqual(result.receipts['ticket-missing'], undefined);
  }

  // Receipt polling: chunks batches over 1000 ticket IDs.
  {
    const chunkSizes: number[] = [];
    const ids = Array.from({ length: EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE + 25 }, (_, i) => `t-${i}`);
    const mockFetch = async (_input: any, init: any) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      chunkSizes.push(body.ids.length);
      const data: Record<string, any> = {};
      for (const id of body.ids) {
        data[id] = { status: 'ok' };
      }
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createExpoPushClient({ fetchImpl: mockFetch, timeoutMs: 1000 });
    const result = await client.getReceipts(ids);
    assert.deepStrictEqual(chunkSizes, [EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE, 25]);
    assert.strictEqual(Object.keys(result.receipts).length, EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE + 25);
  }

  // Receipt polling: HTTP 429, 5xx, malformed JSON/shape, invalid status, timeout, network error.
  {
    const client429 = createExpoPushClient({
      fetchImpl: async () => new Response(JSON.stringify({ errors: [{ code: 'RATE' }] }), { status: 429 }),
      timeoutMs: 1000,
    });
    await assert.rejects(
      () => client429.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_HTTP_ERROR' && err?.statusCode === 429
    );

    const client500 = createExpoPushClient({
      fetchImpl: async () => new Response(JSON.stringify({ errors: [{ code: 'ERR' }] }), { status: 500 }),
      timeoutMs: 1000,
    });
    await assert.rejects(
      () => client500.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_HTTP_ERROR' && err?.statusCode === 500
    );

    const clientBadJson = createExpoPushClient({
      fetchImpl: async () => new Response('{oops', { status: 200 }),
      timeoutMs: 1000,
    });
    await assert.rejects(
      () => clientBadJson.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_MALFORMED_RESPONSE'
    );

    const clientBadShape = createExpoPushClient({
      fetchImpl: async () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
      timeoutMs: 1000,
    });
    await assert.rejects(
      () => clientBadShape.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_MALFORMED_RESPONSE'
    );

    const clientBadStatus = createExpoPushClient({
      fetchImpl: async () => new Response(JSON.stringify({ data: { 't-1': { status: 'weird' } } }), { status: 200 }),
      timeoutMs: 1000,
    });
    await assert.rejects(
      () => clientBadStatus.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_MALFORMED_RESPONSE'
    );

    const clientTimeout = createExpoPushClient({
      fetchImpl: async (_input: any, init: any) =>
        new Promise((_resolve, reject) => {
          const onAbort = () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          };
          if (init?.signal?.aborted) return onAbort();
          init?.signal?.addEventListener('abort', onAbort, { once: true });
        }),
      timeoutMs: 20,
    });
    await assert.rejects(
      () => clientTimeout.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_TIMEOUT'
    );

    const clientNetwork = createExpoPushClient({
      fetchImpl: async () => {
        throw new Error('offline');
      },
      timeoutMs: 1000,
    });
    await assert.rejects(
      () => clientNetwork.getReceipts(['t-1']),
      (err: any) => err?.code === 'EXPO_PUSH_NETWORK_ERROR'
    );
  }

  console.log('All Expo push client tests passed cleanly.');
}

main().catch((err) => {
  console.error('Expo push client test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
