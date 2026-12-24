import assert from 'assert';
import crypto from 'crypto';

import { env } from '../config/env';
import {
  ChapaGatewayError,
  ChapaVerifyPaymentResult,
  createChapaClient,
  FetchLike,
} from '../modules/payments/chapa.client';

interface CapturedLogEntry {
  args: unknown[];
  serialized: string;
}

function makeValidData(txRef: string, overrides: Record<string, unknown> = {}) {
  return {
    chapa_reference: 'CH-VALID-001',
    merchant_reference: txRef,
    amount: 200000,
    service_fee: 0,
    currency: 'ETB',
    status: 'SUCCESS',
    ...overrides,
  };
}

function makeClientWithMockBody(
  privateKey: string,
  body: unknown,
  httpStatus = 200
) {
  const fetchImpl: FetchLike = async () =>
    new Response(JSON.stringify(body), {
      status: httpStatus,
      headers: { 'Content-Type': 'application/json' },
    });

  return createChapaClient({
    privateKey,
    fetchImpl,
  });
}

async function runWithCapturedConsoleError<T>(
  fn: () => Promise<T>
): Promise<{ result: T; logs: CapturedLogEntry[] }> {
  const logs: CapturedLogEntry[] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const serialized = args
      .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
      .join(' ');
    logs.push({ args, serialized });
  };
  try {
    const result = await fn();
    return { result, logs };
  } finally {
    console.error = origConsoleError;
  }
}

function assertMalformedGatewayError(err: unknown, expectedHttpStatus = 200): void {
  assert.ok(err instanceof ChapaGatewayError, `Expected ChapaGatewayError, got ${String(err)}`);
  assert.strictEqual(err.statusCode, 502);
  assert.strictEqual(err.code, 'PAYMENT_GATEWAY_ERROR');
  assert.strictEqual(
    err.message,
    'Payment provider returned an unexpected verification response.'
  );
  assert.strictEqual(err.reason, 'malformed_response');
  assert.strictEqual(err.httpStatus, expectedHttpStatus);
}

function getDiagnosticObject(logs: CapturedLogEntry[]): Record<string, any> {
  assert.strictEqual(logs.length, 1, `Expected 1 diagnostic log entry, got ${logs.length}`);
  assert.strictEqual(logs[0].args[0], 'Chapa API v2 unexpected verification response:');
  const diagnostic = logs[0].args[1] as Record<string, any>;
  assert.ok(diagnostic && typeof diagnostic === 'object');
  return diagnostic;
}

export async function runChapaVerifyDiagnosticsTests(): Promise<void> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const testPrivateKey = `CHASECK_DIAG_SECRET_${suffix}`;
  const txRef = `ACP-DIAG-${suffix}`;
  const piiName = 'Abebe Kebede';
  const piiEmail = `customer.${suffix}@example.com`;
  const piiPhone = '+251911223344';
  const piiAddress = 'Bole Subcity Street 42';
  const rawTokenSentinel = `ULTRA_SENSITIVE_TOKEN_${suffix}`;

  const pass = (label: string) => console.log(`[PASS] ${label}`);
  const shouldAssertLogs = env.NODE_ENV !== 'test';

  // 1. HTTP 200 with top-level status "error"
  {
    const client = makeClientWithMockBody(testPrivateKey, {
      status: 'error',
      message: `Lookup failed for ${piiEmail}`,
      data: makeValidData(txRef, { customer: { email: piiEmail } }),
    });

    const { logs } = await runWithCapturedConsoleError(async () => {
      await assert.rejects(
        () => client.verifyPayment(txRef),
        (err: unknown) => {
          assertMalformedGatewayError(err, 200);
          return true;
        }
      );
    });

    if (shouldAssertLogs) {
      const diag = getDiagnosticObject(logs);
      assert.strictEqual(diag.operation, 'verify_payment');
      assert.strictEqual(diag.httpStatus, 200);
      assert.strictEqual(diag.reason, 'non_success_envelope_status');
      assert.strictEqual(diag.topLevelStatus, 'error');
      assert.strictEqual(diag.dataFieldTypes.customer, 'object');
      assert.deepStrictEqual(diag.issues, []);
      assert.ok(!logs[0].serialized.includes(piiEmail));
      assert.ok(!logs[0].serialized.includes(testPrivateKey));
    }
    pass('1. HTTP 200 with top-level status error');
  }

  // 2. HTTP 200 with top-level status "pending"
  {
    const client = makeClientWithMockBody(testPrivateKey, {
      status: 'pending',
      data: makeValidData(txRef, { status: 'PENDING' }),
    });

    const { logs } = await runWithCapturedConsoleError(async () => {
      await assert.rejects(
        () => client.verifyPayment(txRef),
        (err: unknown) => {
          assertMalformedGatewayError(err, 200);
          return true;
        }
      );
    });

    if (shouldAssertLogs) {
      const diag = getDiagnosticObject(logs);
      assert.strictEqual(diag.reason, 'non_success_envelope_status');
      assert.strictEqual(diag.topLevelStatus, 'pending');
      assert.strictEqual(diag.httpStatus, 200);
    }
    pass('2. HTTP 200 with top-level status pending');
  }

  // 3. HTTP 200 with missing data, null data, and non-object root
  {
    const cases: Array<{ label: string; body: unknown; expectedBodyType: string; expectedDataType: string }> = [
      { label: 'missing data', body: { status: 'success', message: 'ok' }, expectedBodyType: 'object', expectedDataType: 'undefined' },
      { label: 'null data', body: { status: 'success', data: null }, expectedBodyType: 'object', expectedDataType: 'null' },
      { label: 'array root', body: [rawTokenSentinel], expectedBodyType: 'array', expectedDataType: 'undefined' },
      { label: 'string root', body: rawTokenSentinel, expectedBodyType: 'string', expectedDataType: 'undefined' },
    ];

    for (const tc of cases) {
      const client = makeClientWithMockBody(testPrivateKey, tc.body);
      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.strictEqual(diag.reason, 'schema_validation_failed', tc.label);
        assert.strictEqual(diag.bodyType, tc.expectedBodyType, tc.label);
        assert.strictEqual(diag.dataType, tc.expectedDataType, tc.label);
        assert.ok(diag.issues.length > 0, tc.label);
        assert.ok(!logs[0].serialized.includes(rawTokenSentinel), tc.label);
      }
    }
    pass('3. HTTP 200 with missing/null data and non-object roots');
  }

  // 4. Missing or invalid chapa_reference
  {
    const invalidRefs: Array<{ value: unknown; received: string; omit?: boolean }> = [
      { value: undefined, received: 'undefined', omit: true },
      { value: null, received: 'null' },
      { value: '   ', received: 'string' },
      { value: 12345, received: 'number' },
    ];

    for (const tc of invalidRefs) {
      const data = makeValidData(txRef);
      if (tc.omit) {
        delete (data as Record<string, unknown>).chapa_reference;
      } else {
        (data as Record<string, unknown>).chapa_reference = tc.value;
      }

      const client = makeClientWithMockBody(testPrivateKey, { status: 'success', data });
      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        const issue = diag.issues.find((i: any) => i.path === 'data.chapa_reference');
        assert.ok(issue, `Expected issue for data.chapa_reference (${tc.received})`);
        assert.strictEqual(issue.received, tc.received);
        if (!tc.omit) {
          assert.strictEqual(diag.dataFieldTypes.chapa_reference, tc.received);
        }
      }
    }
    pass('4. Missing or invalid chapa_reference');
  }

  // 5. Missing or invalid merchant_reference
  {
    const invalidRefs: Array<{ value: unknown; received: string; omit?: boolean }> = [
      { value: undefined, received: 'undefined', omit: true },
      { value: null, received: 'null' },
      { value: '', received: 'string' },
      { value: { nested: rawTokenSentinel }, received: 'object' },
    ];

    for (const tc of invalidRefs) {
      const data = makeValidData(txRef);
      if (tc.omit) {
        delete (data as Record<string, unknown>).merchant_reference;
      } else {
        (data as Record<string, unknown>).merchant_reference = tc.value;
      }

      const client = makeClientWithMockBody(testPrivateKey, { status: 'success', data });
      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        const issue = diag.issues.find((i: any) => i.path === 'data.merchant_reference');
        assert.ok(issue, `Expected issue for data.merchant_reference (${tc.received})`);
        assert.strictEqual(issue.received, tc.received);
        assert.ok(!logs[0].serialized.includes(rawTokenSentinel));
      }
    }
    pass('5. Missing or invalid merchant_reference');
  }

  // 6. Missing or invalid currency / data.status
  {
    const cases: Array<{ field: string; value: unknown; omit?: boolean }> = [
      { field: 'currency', value: undefined, omit: true },
      { field: 'currency', value: null },
      { field: 'currency', value: 'ET' },
      { field: 'currency', value: 'ETBB' },
      { field: 'currency', value: 230 },
      { field: 'status', value: undefined, omit: true },
      { field: 'status', value: null },
      { field: 'status', value: '   ' },
      { field: 'status', value: true },
    ];

    for (const tc of cases) {
      const data = makeValidData(txRef);
      if (tc.omit) {
        delete (data as Record<string, unknown>)[tc.field];
      } else {
        (data as Record<string, unknown>)[tc.field] = tc.value;
      }

      const client = makeClientWithMockBody(testPrivateKey, { status: 'success', data });
      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.ok(
          diag.issues.some((i: any) => i.path === `data.${tc.field}`),
          `Expected issue for data.${tc.field}`
        );
      }
    }
    pass('6. Missing or invalid currency and status');
  }

  // 7. Decimal amount and decimal service_fee formats (number & string)
  {
    const cases: Array<{ field: 'amount' | 'service_fee'; value: unknown }> = [
      { field: 'amount', value: 2000.5 },
      { field: 'amount', value: '2000.00' },
      { field: 'amount', value: 0 },
      { field: 'service_fee', value: 25.5 },
      { field: 'service_fee', value: '25.00' },
      { field: 'service_fee', value: -1 },
    ];

    for (const tc of cases) {
      const data = makeValidData(txRef, { [tc.field]: tc.value });
      const client = makeClientWithMockBody(testPrivateKey, { status: 'success', data });
      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.ok(
          diag.issues.some((i: any) => i.path === `data.${tc.field}`),
          `Expected issue for data.${tc.field}=${String(tc.value)}`
        );
        assert.ok(!logs[0].serialized.includes('2000.5'));
        assert.ok(!logs[0].serialized.includes('2000.00'));
        assert.ok(!logs[0].serialized.includes('25.5'));
        assert.ok(!logs[0].serialized.includes('25.00'));
      }
    }
    pass('7. Decimal amount and service_fee formats rejected');
  }

  // 8. Non-string optional fields
  {
    const cases: Array<{ field: string; value: unknown; received: string }> = [
      { field: 'payment_method', value: 123, received: 'number' },
      { field: 'processor_reference', value: { id: rawTokenSentinel }, received: 'object' },
      { field: 'failure_reason', value: [rawTokenSentinel], received: 'array' },
      { field: 'reason', value: false, received: 'boolean' },
    ];

    for (const tc of cases) {
      const data = makeValidData(txRef, { [tc.field]: tc.value });
      const client = makeClientWithMockBody(testPrivateKey, { status: 'success', data });
      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        const issue = diag.issues.find((i: any) => i.path === `data.${tc.field}`);
        assert.ok(issue, `Expected issue for data.${tc.field}`);
        assert.strictEqual(issue.received, tc.received);
        assert.strictEqual(diag.dataFieldTypes[tc.field], tc.received);
        assert.ok(!logs[0].serialized.includes(rawTokenSentinel));
      }
    }
    pass('8. Non-string optional fields rejected with safe type logging');
  }

  // 9. Safe diagnostic logging: no secret, token, PII, or unsafe key leakage + truncation
  {
    const extraDataFields: Record<string, unknown> = {
      [testPrivateKey]: 'val1',
      [`CHAPA_TEST_${suffix}`]: 'val_test_key',
      [`CHAPA_LIVE_${suffix}`]: 'val_live_key',
      [`CHAPUBK_${suffix}`]: 'val_pub_key',
      [`secret_${suffix}`]: rawTokenSentinel,
      [piiEmail]: piiPhone,
      customer: {
        name: piiName,
        email: piiEmail,
        phone_number: piiPhone,
        address: piiAddress,
      },
      authorization: `Bearer ${testPrivateKey}`,
    };
    for (let i = 0; i < 35; i++) {
      extraDataFields[`extra_field_${i}`] = `value_${i}_${rawTokenSentinel}`;
    }

    const client = makeClientWithMockBody(testPrivateKey, {
      status: rawTokenSentinel,
      message: `Bearer ${testPrivateKey} ${piiName} ${piiEmail} ${piiPhone} ${piiAddress}`,
      [testPrivateKey]: rawTokenSentinel,
      data: {
        ...extraDataFields,
        chapa_reference: null,
        merchant_reference: txRef,
        amount: 200000,
        currency: 'ETB',
        status: 'SUCCESS',
      },
    });

    const { logs } = await runWithCapturedConsoleError(async () => {
      await assert.rejects(
        () => client.verifyPayment(txRef),
        (err: unknown) => {
          assertMalformedGatewayError(err, 200);
          return true;
        }
      );
    });

    if (shouldAssertLogs) {
      const diag = getDiagnosticObject(logs);
      const output = logs[0].serialized;
      for (const secret of [
        testPrivateKey,
        `CHAPA_TEST_${suffix}`,
        `CHAPA_LIVE_${suffix}`,
        `CHAPUBK_${suffix}`,
        rawTokenSentinel,
        piiName,
        piiEmail,
        piiPhone,
        piiAddress,
        'Bearer ',
      ]) {
        assert.ok(!output.includes(secret), `Diagnostic log leaked sensitive value: ${secret}`);
      }
      assert.strictEqual(diag.topLevelStatus, '[non_standard_status]');
      assert.ok(diag.topLevelKeys.includes('[REDACTED_KEY]'));
      assert.strictEqual(diag.dataFieldsTruncated, true);
      assert.strictEqual(Object.keys(diag.dataFieldTypes).length <= 30, true);
      assert.strictEqual(diag.dataFieldTypes['[REDACTED_KEY]'] !== undefined, true);
    }
    pass('9. Safe diagnostic logging prevents secret, token, PII, and key leakage');
  }

  // 10. No database write (record_verified_payment_result RPC) after invalid provider responses
  {
    const dbPath = require.resolve('../config/db');
    const servicePath = require.resolve('../modules/payments/payments.service');
    const origDbCache = require.cache[dbPath];
    const origServiceCache = require.cache[servicePath];

    const storedPayment = {
      id: '00000000-0000-4000-8000-000000000001',
      order_id: '00000000-0000-4000-8000-000000000002',
      order_reference: 'AC-TEST-0001',
      order_status: 'pending',
      tx_ref: txRef,
      provider_reference: null,
      amount_etb: '2000.00',
      currency: 'ETB',
      payment_status: 'initiated',
      is_server_verified: false,
      verified_at: null,
      requires_refund_review: false,
      refund_review_reason: null,
    };

    let serviceRoleTxCalls = 0;
    const origDbExports = origDbCache?.exports ?? require('../config/db');
    const stubbedDbExports = {
      ...origDbExports,
      withAuthenticatedUser: async (
        _userId: string,
        fn: (client: unknown) => Promise<unknown>
      ) => {
        const fakeClient = {
          query: async () => ({ rows: [storedPayment] }),
        };
        return fn(fakeClient);
      },
      withServiceRolePaymentTransaction: async () => {
        serviceRoleTxCalls += 1;
        throw new Error('withServiceRolePaymentTransaction must NOT be called!');
      },
    };

    require.cache[dbPath] = {
      ...(origDbCache ?? { id: dbPath, filename: dbPath, loaded: true }),
      exports: stubbedDbExports,
    } as NodeModule;
    delete require.cache[servicePath];

    try {
      // Load payments.service fresh against the stubbed db module (zero real DB access).
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { verifyCustomerPayment } = require('../modules/payments/payments.service') as {
        verifyCustomerPayment: (
          customerId: string,
          ref: string,
          deps?: { chapaClient: ReturnType<typeof createChapaClient> }
        ) => Promise<unknown>;
      };

      const invalidBodies = [
        { status: 'error', data: makeValidData(txRef) },
        { status: 'pending', data: makeValidData(txRef) },
        { status: 'success', data: null },
        { status: 'success', data: makeValidData(txRef, { chapa_reference: null }) },
        { status: 'success', data: makeValidData(txRef, { chapa_reference: null, status: 'FAILED' }) },
        { status: 'success', data: makeValidData(txRef, { chapa_reference: null, status: 'CANCELLED' }) },
        { status: 'success', data: makeValidData(txRef, { chapa_reference: null, status: 'INITIATED' }) },
        { status: 'success', data: makeValidData(txRef, { chapa_reference: null, status: 'UNKNOWN_STATUS_XYZ' }) },
        { status: 'success', data: makeValidData(txRef, { chapa_reference: null, status: rawTokenSentinel }) },
        { status: 'success', data: makeValidData(txRef, { amount: '2000.00' }) },
      ];

      for (const body of invalidBodies) {
        const mockClient = makeClientWithMockBody(testPrivateKey, body);
        await runWithCapturedConsoleError(async () => {
          await assert.rejects(
            () =>
              verifyCustomerPayment(
                '00000000-0000-4000-8000-000000000003',
                txRef,
                { chapaClient: mockClient }
              ),
            (err: unknown) => {
              assertMalformedGatewayError(err, 200);
              return true;
            }
          );
        });
      }

      assert.strictEqual(serviceRoleTxCalls, 0);
      assert.strictEqual(storedPayment.payment_status, 'initiated');
      assert.strictEqual(storedPayment.is_server_verified, false);
    } finally {
      if (origDbCache) {
        require.cache[dbPath] = origDbCache;
      } else {
        delete require.cache[dbPath];
      }
      if (origServiceCache) {
        require.cache[servicePath] = origServiceCache;
      } else {
        delete require.cache[servicePath];
      }
    }
    pass('10. No database update attempted after invalid provider responses');
  }

  // Regression sanity: valid SUCCESS / PENDING / FAILED / CANCELLED & unsupported status
  {
    const validSuccess = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { amount: '200000', service_fee: '5000' }),
    }).verifyPayment(txRef);
    assert.strictEqual(validSuccess.mappedStatus, 'succeeded');
    assert.strictEqual(validSuccess.amountMinor, 200000);
    assert.strictEqual(validSuccess.serviceFeeMinor, 5000);

    const validPending = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { status: 'PENDING', service_fee: null }),
    }).verifyPayment(txRef);
    assert.strictEqual(validPending.mappedStatus, 'pending');
    assert.strictEqual(validPending.serviceFeeMinor, 0);

    const validFailed = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { status: 'FAILED', reason: 'Declined' }),
    }).verifyPayment(txRef);
    assert.strictEqual(validFailed.mappedStatus, 'failed');
    assert.strictEqual(validFailed.failureReason, 'Declined');

    const validCancelled = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { status: 'CANCELLED' }),
    }).verifyPayment(txRef);
    assert.strictEqual(validCancelled.mappedStatus, 'cancelled');

    await assert.rejects(
      () =>
        makeClientWithMockBody(testPrivateKey, {
          status: 'success',
          data: makeValidData(txRef, { status: 'REFUNDED' }),
        }).verifyPayment(txRef),
      (err: unknown) => {
        assert.ok(err instanceof ChapaGatewayError);
        assert.strictEqual(err.reason, 'unsupported_provider_status');
        assert.strictEqual(err.providerStatus, 'REFUNDED');
        return true;
      }
    );

    pass('11. Regression checks for valid and unsupported provider statuses');
  }

  // 12. Safe transaction status (data.status) diagnostics with allowlist & redaction
  {
    const allowlistedCases: Array<{ input: string; expected: string }> = [
      { input: 'SUCCESS', expected: 'SUCCESS' },
      { input: 'success', expected: 'SUCCESS' },
      { input: 'FAILED', expected: 'FAILED' },
      { input: 'failed', expected: 'FAILED' },
      { input: 'INITIATED', expected: 'INITIATED' },
      { input: '  initiated  ', expected: 'INITIATED' },
      { input: 'cancelled', expected: 'CANCELLED' },
      { input: 'canceled', expected: 'CANCELED' },
      { input: 'expired', expected: 'EXPIRED' },
      { input: 'processing', expected: 'PROCESSING' },
      { input: 'reversed', expected: 'REVERSED' },
      { input: 'refunded', expected: 'REFUNDED' },
    ];

    for (const tc of allowlistedCases) {
      const client = makeClientWithMockBody(testPrivateKey, {
        status: 'success',
        data: makeValidData(txRef, { chapa_reference: null, status: tc.input }),
      });

      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.strictEqual(diag.reason, 'schema_validation_failed');
        assert.strictEqual(diag.dataStatusType, 'string');
        assert.strictEqual(diag.dataStatus, tc.expected);
        assert.strictEqual(diag.dataFieldTypes.chapa_reference, 'null');
        assert.ok(
          diag.issues.some((i: any) => i.path === 'data.chapa_reference'),
          `Expected chapa_reference issue for status ${tc.input}`
        );
      }
    }

    // PENDING with non-success envelope still logs normalized dataStatus: 'PENDING'
    {
      const client = makeClientWithMockBody(testPrivateKey, {
        status: 'pending',
        data: makeValidData(txRef, { chapa_reference: null, status: '  pending  ' }),
      });

      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.strictEqual(diag.reason, 'non_success_envelope_status');
        assert.strictEqual(diag.topLevelStatus, 'pending');
        assert.strictEqual(diag.dataStatusType, 'string');
        assert.strictEqual(diag.dataStatus, 'PENDING');
      }
    }

    // Missing data.status
    {
      const data = makeValidData(txRef, { chapa_reference: null });
      delete (data as Record<string, unknown>).status;
      const client = makeClientWithMockBody(testPrivateKey, { status: 'success', data });

      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.strictEqual(diag.dataStatusType, 'undefined');
        assert.strictEqual('dataStatus' in diag, false);
        assert.ok(diag.issues.some((i: any) => i.path === 'data.status'));
      }
    }

    // Non-string data.status
    for (const tc of [
      { value: null, expectedType: 'null' },
      { value: 200, expectedType: 'number' },
      { value: true, expectedType: 'boolean' },
      { value: { secret: rawTokenSentinel }, expectedType: 'object' },
      { value: [rawTokenSentinel], expectedType: 'array' },
    ]) {
      const client = makeClientWithMockBody(testPrivateKey, {
        status: 'success',
        data: makeValidData(txRef, { chapa_reference: null, status: tc.value }),
      });

      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.strictEqual(diag.dataStatusType, tc.expectedType);
        assert.strictEqual('dataStatus' in diag, false);
        assert.ok(!logs[0].serialized.includes(rawTokenSentinel));
      }
    }

    // Unknown, empty, sensitive, and malicious status strings -> [non_standard_status]
    const redactedStatusValues = [
      'CHARGE_CREATED',
      'TOTALLY_UNKNOWN_STATUS',
      '',
      '   ',
      testPrivateKey,
      rawTokenSentinel,
      `Bearer ${testPrivateKey}`,
      piiEmail,
      'SUCCESS\nINJECTED_LOG_LINE',
      '<script>alert(1)</script>',
      'SUCCESS; DROP TABLE payments;',
    ];

    for (const badStatus of redactedStatusValues) {
      const client = makeClientWithMockBody(testPrivateKey, {
        status: 'success',
        data: makeValidData(txRef, { chapa_reference: null, status: badStatus }),
      });

      const { logs } = await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });

      if (shouldAssertLogs) {
        const diag = getDiagnosticObject(logs);
        assert.strictEqual(diag.dataStatusType, 'string');
        assert.strictEqual(diag.dataStatus, '[non_standard_status]');
        if (badStatus.trim().length > 0) {
          assert.ok(
            !logs[0].serialized.includes(badStatus),
            `Diagnostic log leaked unsafe data.status value: ${badStatus}`
          );
        }
        assert.ok(!logs[0].serialized.includes(testPrivateKey));
        assert.ok(!logs[0].serialized.includes(rawTokenSentinel));
        assert.ok(!logs[0].serialized.includes(piiEmail));
      }
    }

    pass('12. Safe data.status diagnostics allowlist, type handling, and redaction');
  }

  // 13. Conditional chapa_reference validation (Task 8D.5C)
  {
    // PENDING with null chapa_reference -> allowed, maps to pending with null reference
    const pendingNullRef = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { chapa_reference: null, status: 'PENDING' }),
    }).verifyPayment(txRef);
    assert.strictEqual(pendingNullRef.mappedStatus, 'pending');
    assert.strictEqual(pendingNullRef.chapaReference, null);
    assert.strictEqual(pendingNullRef.merchantReference, txRef);

    // PENDING with missing (omitted) chapa_reference -> allowed, maps to pending with null reference
    const pendingMissingData = makeValidData(txRef, { status: '  pending  ' });
    delete (pendingMissingData as Record<string, unknown>).chapa_reference;
    const pendingMissingRef = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: pendingMissingData,
    }).verifyPayment(txRef);
    assert.strictEqual(pendingMissingRef.mappedStatus, 'pending');
    assert.strictEqual(pendingMissingRef.chapaReference, null);

    // PENDING with valid chapa_reference -> preserved
    const pendingWithRef = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { chapa_reference: 'CH-PEND-001', status: 'PENDING' }),
    }).verifyPayment(txRef);
    assert.strictEqual(pendingWithRef.mappedStatus, 'pending');
    assert.strictEqual(pendingWithRef.chapaReference, 'CH-PEND-001');

    // PENDING with empty/whitespace/non-string chapa_reference -> still fails closed
    for (const invalidPendingRef of ['', '   ', 12345]) {
      const client = makeClientWithMockBody(testPrivateKey, {
        status: 'success',
        data: makeValidData(txRef, { chapa_reference: invalidPendingRef, status: 'PENDING' }),
      });
      await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => client.verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });
    }

    // SUCCESS with valid chapa_reference -> succeeds
    const successWithRef = await makeClientWithMockBody(testPrivateKey, {
      status: 'success',
      data: makeValidData(txRef, { chapa_reference: 'CH-OK-8D5C', status: 'SUCCESS' }),
    }).verifyPayment(txRef);
    assert.strictEqual(successWithRef.mappedStatus, 'succeeded');
    assert.strictEqual(successWithRef.chapaReference, 'CH-OK-8D5C');

    // SUCCESS with null or missing chapa_reference -> must fail closed
    const successMissingData = makeValidData(txRef, { status: 'SUCCESS' });
    delete (successMissingData as Record<string, unknown>).chapa_reference;
    for (const data of [
      makeValidData(txRef, { chapa_reference: null, status: 'SUCCESS' }),
      successMissingData,
    ]) {
      await runWithCapturedConsoleError(async () => {
        await assert.rejects(
          () => makeClientWithMockBody(testPrivateKey, { status: 'success', data }).verifyPayment(txRef),
          (err: unknown) => {
            assertMalformedGatewayError(err, 200);
            return true;
          }
        );
      });
    }

    // FAILED / CANCELLED with null or missing chapa_reference -> must fail closed
    for (const terminalStatus of ['FAILED', 'CANCELLED']) {
      const missingData = makeValidData(txRef, { status: terminalStatus });
      delete (missingData as Record<string, unknown>).chapa_reference;
      for (const data of [
        makeValidData(txRef, { chapa_reference: null, status: terminalStatus }),
        missingData,
      ]) {
        await runWithCapturedConsoleError(async () => {
          await assert.rejects(
            () => makeClientWithMockBody(testPrivateKey, { status: 'success', data }).verifyPayment(txRef),
            (err: unknown) => {
              assertMalformedGatewayError(err, 200);
              return true;
            }
          );
        });
      }
    }

    // Service-layer reconciliation & DB RPC guarantees (zero real DB access)
    const dbPath = require.resolve('../config/db');
    const servicePath = require.resolve('../modules/payments/payments.service');
    const origDbCache = require.cache[dbPath];
    const origServiceCache = require.cache[servicePath];

    const storedPayment = {
      id: '00000000-0000-4000-8000-000000000011',
      order_id: '00000000-0000-4000-8000-000000000012',
      order_reference: 'AC-TEST-8D5C',
      order_status: 'pending',
      tx_ref: txRef,
      provider_reference: null,
      amount_etb: '2000.00',
      currency: 'ETB',
      payment_status: 'initiated',
      is_server_verified: false,
      verified_at: null,
      requires_refund_review: false,
      refund_review_reason: null,
    };

    const capturedRpcCalls: unknown[][] = [];
    const origDbExports = origDbCache?.exports ?? require('../config/db');
    const stubbedDbExports = {
      ...origDbExports,
      withAuthenticatedUser: async (
        _userId: string,
        fn: (client: unknown) => Promise<unknown>
      ) => fn({ query: async () => ({ rows: [storedPayment] }) }),
      withServiceRolePaymentTransaction: async (
        fn: (client: unknown) => Promise<unknown>
      ) =>
        fn({
          query: async (_sql: string, params: unknown[]) => {
            capturedRpcCalls.push(params);
            return {
              rows: [
                {
                  payment_id: storedPayment.id,
                  order_id: storedPayment.order_id,
                  order_reference: storedPayment.order_reference,
                  order_status: 'pending',
                  tx_ref: txRef,
                  provider_reference: null,
                  amount_etb: '2000.00',
                  amount_minor: 200000,
                  currency: 'ETB',
                  payment_status: 'pending',
                  is_server_verified: false,
                  verified_at: null,
                  requires_refund_review: false,
                  refund_review_reason: null,
                  outcome: 'pending',
                },
              ],
            };
          },
        }),
    };

    require.cache[dbPath] = {
      ...(origDbCache ?? { id: dbPath, filename: dbPath, loaded: true }),
      exports: stubbedDbExports,
    } as NodeModule;
    delete require.cache[servicePath];

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { verifyCustomerPayment } = require('../modules/payments/payments.service') as {
        verifyCustomerPayment: (
          customerId: string,
          ref: string,
          deps?: {
            chapaClient: {
              createHostedCheckout: ReturnType<typeof createChapaClient>['createHostedCheckout'];
              verifyPayment: (ref: string) => Promise<ChapaVerifyPaymentResult>;
            };
          }
        ) => Promise<{
          payment_status: string;
          is_server_verified: boolean;
          verified_at: string | null;
          order_status: string;
          outcome: string;
        }>;
      };

      // Mismatched merchant_reference, amount, and currency on PENDING (null ref) must fail before DB RPC
      const mismatchCases: Array<{ data: Record<string, unknown>; expectedCode: string }> = [
        {
          data: makeValidData('WRONG-MERCHANT-REF', { chapa_reference: null, status: 'PENDING' }),
          expectedCode: 'PAYMENT_REFERENCE_MISMATCH',
        },
        {
          data: makeValidData(txRef, { chapa_reference: null, status: 'PENDING', amount: 199900 }),
          expectedCode: 'PAYMENT_AMOUNT_MISMATCH',
        },
        {
          data: makeValidData(txRef, { chapa_reference: null, status: 'PENDING', currency: 'USD' }),
          expectedCode: 'PAYMENT_CURRENCY_MISMATCH',
        },
      ];

      for (const tc of mismatchCases) {
        const mockClient = makeClientWithMockBody(testPrivateKey, {
          status: 'success',
          data: tc.data,
        });
        await runWithCapturedConsoleError(async () => {
          await assert.rejects(
            () => verifyCustomerPayment('00000000-0000-4000-8000-000000000013', txRef, { chapaClient: mockClient }),
            (err: unknown) => {
              const e = err as { statusCode?: number; code?: string };
              assert.strictEqual(e.statusCode, 502);
              assert.strictEqual(e.code, tc.expectedCode);
              return true;
            }
          );
        });
      }
      assert.strictEqual(capturedRpcCalls.length, 0);

      // Defense-in-depth: succeeded without chapaReference must fail closed before DB RPC
      const forgedSucceededClient = {
        createHostedCheckout: makeClientWithMockBody(testPrivateKey, {}).createHostedCheckout,
        verifyPayment: async (): Promise<ChapaVerifyPaymentResult> => ({
          chapaReference: null,
          merchantReference: txRef,
          amountMinor: 200000,
          serviceFeeMinor: 0,
          currency: 'ETB',
          providerStatus: 'SUCCESS',
          mappedStatus: 'succeeded',
          paymentMethod: null,
          processorReference: null,
          failureReason: null,
          rawPayload: {},
        }),
      };
      await assert.rejects(
        () => verifyCustomerPayment('00000000-0000-4000-8000-000000000013', txRef, { chapaClient: forgedSucceededClient }),
        (err: unknown) => {
          const e = err as { statusCode?: number; code?: string };
          assert.strictEqual(e.statusCode, 502);
          assert.strictEqual(e.code, 'PAYMENT_GATEWAY_ERROR');
          return true;
        }
      );
      assert.strictEqual(capturedRpcCalls.length, 0);

      // Valid PENDING with null chapa_reference records ONLY pending/unverified (never succeeded/verified/confirmed)
      const pendingOkClient = makeClientWithMockBody(testPrivateKey, {
        status: 'success',
        data: makeValidData(txRef, { chapa_reference: null, status: 'PENDING' }),
      });
      const pendingResult = await verifyCustomerPayment(
        '00000000-0000-4000-8000-000000000013',
        txRef,
        { chapaClient: pendingOkClient }
      );
      assert.strictEqual(pendingResult.payment_status, 'pending');
      assert.strictEqual(pendingResult.is_server_verified, false);
      assert.strictEqual(pendingResult.verified_at, null);
      assert.strictEqual(pendingResult.order_status, 'pending');
      assert.strictEqual(pendingResult.outcome, 'pending');

      assert.strictEqual(capturedRpcCalls.length, 1);
      const rpcParams = capturedRpcCalls[0];
      assert.strictEqual(rpcParams[0], txRef);
      assert.strictEqual(rpcParams[1], 'pending');
      assert.strictEqual(rpcParams[2], 200000);
      assert.strictEqual(rpcParams[3], 'ETB');
      assert.strictEqual(rpcParams[4], null);
      assert.strictEqual(rpcParams[5], false);
      assert.strictEqual(rpcParams[6], null);
    } finally {
      if (origDbCache) {
        require.cache[dbPath] = origDbCache;
      } else {
        delete require.cache[dbPath];
      }
      if (origServiceCache) {
        require.cache[servicePath] = origServiceCache;
      } else {
        delete require.cache[servicePath];
      }
    }

    pass('13. Conditional chapa_reference validation & pending-only DB RPC behavior');
  }

  console.log('\nAll Chapa verify diagnostics unit tests passed!');
}

if (require.main === module) {
  runChapaVerifyDiagnosticsTests().catch((err) => {
    console.error(
      'Chapa verify diagnostics tests failed:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
