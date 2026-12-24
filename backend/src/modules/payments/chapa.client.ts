import { z } from 'zod';

import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import {
  nonNegativeMinorUnitsSchema,
  positiveMinorUnitsSchema,
} from './payments.schemas';

export const CHAPA_API_V2_BASE_URL = 'https://api.chapa.global/v2';
const DEFAULT_TIMEOUT_MS = 15_000;

export type ChapaGatewayErrorReason =
  | 'provider_not_found'
  | 'unsupported_provider_status'
  | 'malformed_response'
  | 'http_error'
  | 'network_error';

/**
 * Internal AppError subclass carrying safe provider diagnostic metadata so
 * Admin re-verification can distinguish HTTP 404 / unsupported provider statuses
 * without changing customer-facing PAYMENT_GATEWAY_ERROR JSON responses.
 */
export class ChapaGatewayError extends AppError {
  public readonly reason: ChapaGatewayErrorReason;
  public readonly httpStatus?: number;
  public readonly providerStatus?: string;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    reason: ChapaGatewayErrorReason,
    meta?: { httpStatus?: number; providerStatus?: string }
  ) {
    super(statusCode, code, message);
    this.reason = reason;
    this.httpStatus = meta?.httpStatus;
    this.providerStatus = meta?.providerStatus;
    Object.setPrototypeOf(this, ChapaGatewayError.prototype);
  }
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export interface ChapaHostedCheckoutInput {
  amountMinor: number;
  currency: 'ETB';
  merchantReference: string;
  idempotencyKey: string;
  customer: {
    firstName: string;
    lastName: string;
    email: string;
    phoneNumber?: string | null;
  };
  returnUrl?: string;
  callbackUrl?: string;
  meta?: Record<string, string>;
}

export interface ChapaHostedCheckoutResult {
  checkoutUrl: string;
  createdAt: string | null;
}

export type MappedVerificationStatus = 'succeeded' | 'pending' | 'failed' | 'cancelled';

export interface ChapaVerifyPaymentResult {
  chapaReference: string | null;
  merchantReference: string;
  amountMinor: number;
  serviceFeeMinor: number;
  currency: string;
  providerStatus: string;
  mappedStatus: MappedVerificationStatus;
  paymentMethod: string | null;
  processorReference: string | null;
  failureReason: string | null;
  rawPayload: Record<string, unknown>;
}

export interface ChapaClient {
  createHostedCheckout(input: ChapaHostedCheckoutInput): Promise<ChapaHostedCheckoutResult>;
  verifyPayment(reference: string): Promise<ChapaVerifyPaymentResult>;
}

export interface ChapaClientOptions {
  privateKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

const chapaHostedResponseSchema = z.object({
  status: z.string().trim(),
  message: z.string().optional(),
  data: z.object({
    checkout_url: z
      .string()
      .trim()
      .url('Provider returned an invalid checkout URL.')
      .refine((url) => url.startsWith('https://'), 'Checkout URL must use HTTPS.'),
    created_at: z.string().optional().nullable(),
  }),
});

const chapaVerifyResponseSchema = z
  .object({
    status: z.string().trim(),
    message: z.string().optional(),
    data: z.object({
      chapa_reference: z
        .string()
        .trim()
        .min(1, 'Missing chapa_reference in verification response.')
        .optional()
        .nullable(),
      merchant_reference: z
        .string()
        .trim()
        .min(1, 'Missing merchant_reference in verification response.'),
      amount: positiveMinorUnitsSchema,
      service_fee: nonNegativeMinorUnitsSchema.optional().nullable(),
      currency: z.string().trim().min(3).max(3),
      status: z.string().trim().min(1, 'Missing payment status in verification response.'),
      payment_method: z.string().trim().optional().nullable(),
      processor_reference: z.string().trim().optional().nullable(),
      failure_reason: z.string().trim().optional().nullable(),
      reason: z.string().trim().optional().nullable(),
    }),
  })
  .superRefine((val, ctx) => {
    const normalizedStatus = val.data.status.trim().toUpperCase();
    const hasChapaReference =
      typeof val.data.chapa_reference === 'string' &&
      val.data.chapa_reference.length > 0;

    if (normalizedStatus !== 'PENDING' && !hasChapaReference) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['data', 'chapa_reference'],
        message: 'Missing chapa_reference in verification response.',
      });
    }
  });

export function mapChapaVerificationStatus(providerStatus: string): MappedVerificationStatus {
  const normalized = providerStatus.trim().toUpperCase();
  if (normalized === 'SUCCESS') {
    return 'succeeded';
  }
  if (
    normalized === 'PENDING' ||
    normalized === 'PROCESSING' ||
    normalized === 'INCOMPLETE' ||
    normalized === 'AUTH_NEEDED' ||
    normalized === 'OTP_NEEDED'
  ) {
    return 'pending';
  }
  if (normalized === 'CANCELLED' || normalized === 'CANCELED') {
    return 'cancelled';
  }
  if (normalized === 'FAILED' || normalized === 'BLOCKED') {
    return 'failed';
  }

  const safeProviderStatus = /^[A-Z0-9_-]{1,32}$/.test(normalized)
    ? normalized
    : undefined;

  throw new ChapaGatewayError(
    502,
    'PAYMENT_GATEWAY_ERROR',
    'Payment provider returned an unsupported transaction status.',
    'unsupported_provider_status',
    safeProviderStatus ? { providerStatus: safeProviderStatus } : undefined
  );
}

function sanitizeLogText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:CHAPA|CHASECK|CHAPUBK)_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .trim();

  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}...` : cleaned;
}

function extractSafeChapaErrorInfo(parsedBody: unknown): {
  providerCode?: string;
  providerMessage?: string;
} {
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return {};
  }

  const record = parsedBody as Record<string, unknown>;
  const nestedError =
    record.error && typeof record.error === 'object' && !Array.isArray(record.error)
      ? (record.error as Record<string, unknown>)
      : null;

  const providerCode = sanitizeLogText(nestedError?.code ?? record.code, 64);
  const providerMessage = sanitizeLogText(record.message ?? nestedError?.message, 200);

  return {
    ...(providerCode ? { providerCode } : {}),
    ...(providerMessage ? { providerMessage } : {}),
  };
}

type SafeValueType =
  | 'null'
  | 'array'
  | 'object'
  | 'string'
  | 'number'
  | 'boolean'
  | 'undefined'
  | 'bigint'
  | 'symbol'
  | 'function';

interface DiagnosticIssueLike {
  path: ReadonlyArray<PropertyKey>;
  code: string;
  expected?: unknown;
}

const SAFE_ENVELOPE_STATUSES = new Set([
  'success',
  'error',
  'failed',
  'fail',
  'pending',
  'processing',
  'incomplete',
  'cancelled',
  'canceled',
  'blocked',
  'ok',
  'unauthorized',
  'forbidden',
  'not_found',
  'invalid',
  'timeout',
]);

const SAFE_TRANSACTION_STATUSES = new Set([
  'SUCCESS',
  'PENDING',
  'FAILED',
  'CANCELLED',
  'CANCELED',
  'INITIATED',
  'EXPIRED',
  'PROCESSING',
  'REVERSED',
  'REFUNDED',
]);

const MAX_DIAGNOSTIC_KEYS = 30;
const MAX_DIAGNOSTIC_ISSUES = 20;
const MAX_DIAGNOSTIC_PATH_DEPTH = 8;

function describeValueType(value: unknown): SafeValueType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeDiagnosticKey(key: string): string {
  if (
    /^(?:CHASECK_|CHAPUBK_|CHAPA_(?:TEST|LIVE|PRIVATE|SECRET)_)/i.test(key) ||
    /(?:secret|token|password|authorization|private_key|api_key|bearer)/i.test(key) ||
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(key) ||
    !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)
  ) {
    return '[REDACTED_KEY]';
  }
  return key;
}

function sanitizeTopLevelStatus(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return '[empty_status]';
  }
  return SAFE_ENVELOPE_STATUSES.has(normalized)
    ? normalized
    : '[non_standard_status]';
}

function sanitizeTransactionStatus(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toUpperCase();
  if (!normalized || !SAFE_TRANSACTION_STATUSES.has(normalized)) {
    return '[non_standard_status]';
  }
  return normalized;
}

function getValueAtPath(root: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let current: unknown = root;
  for (const segment of path) {
    if (typeof segment === 'number' && Array.isArray(current)) {
      current = current[segment];
      continue;
    }
    if (typeof segment === 'string' && isPlainRecord(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return undefined;
      }
      current = current[segment];
      continue;
    }
    return undefined;
  }
  return current;
}

function sanitizeIssuePath(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) {
    return '<root>';
  }
  return path
    .slice(0, MAX_DIAGNOSTIC_PATH_DEPTH)
    .map((segment) => {
      if (typeof segment === 'number') {
        return String(segment);
      }
      if (typeof segment === 'string') {
        return sanitizeDiagnosticKey(segment);
      }
      return '[symbol]';
    })
    .join('.');
}

function buildSafeVerifyDiagnosticSummary(
  httpStatus: number,
  raw: unknown,
  reason: 'schema_validation_failed' | 'non_success_envelope_status',
  issues: ReadonlyArray<DiagnosticIssueLike>
) {
  const isBodyObj = isPlainRecord(raw);
  const rawTopKeys = isBodyObj ? Object.keys(raw) : [];
  const topLevelKeys = rawTopKeys.slice(0, MAX_DIAGNOSTIC_KEYS).map(sanitizeDiagnosticKey);
  const rawStatus = isBodyObj ? raw.status : undefined;
  const rawData = isBodyObj ? raw.data : undefined;
  const dataRecord = isPlainRecord(rawData) ? rawData : null;
  const rawDataStatus = dataRecord ? dataRecord.status : undefined;
  const rawDataKeys = dataRecord ? Object.keys(dataRecord) : [];
  const dataFieldTypes: Record<string, SafeValueType> = {};
  if (dataRecord) {
    for (const key of rawDataKeys.slice(0, MAX_DIAGNOSTIC_KEYS)) {
      const safeKey = sanitizeDiagnosticKey(key);
      dataFieldTypes[safeKey] = describeValueType(dataRecord[key]);
    }
  }

  const safeIssues = issues.slice(0, MAX_DIAGNOSTIC_ISSUES).map((issue) => {
    const expected =
      typeof issue.expected === 'string' && /^[A-Za-z0-9_|-]{1,32}$/.test(issue.expected)
        ? issue.expected
        : undefined;
    return {
      path: sanitizeIssuePath(issue.path),
      code: issue.code,
      ...(expected ? { expected } : {}),
      received: describeValueType(getValueAtPath(raw, issue.path)),
    };
  });

  const topLevelStatus = sanitizeTopLevelStatus(rawStatus);
  const dataStatus = sanitizeTransactionStatus(rawDataStatus);

  return {
    operation: 'verify_payment' as const,
    httpStatus,
    reason,
    bodyType: describeValueType(raw),
    topLevelKeys,
    topLevelKeysTruncated: rawTopKeys.length > MAX_DIAGNOSTIC_KEYS,
    topLevelStatusType: describeValueType(rawStatus),
    ...(topLevelStatus !== undefined ? { topLevelStatus } : {}),
    dataType: describeValueType(rawData),
    dataStatusType: describeValueType(rawDataStatus),
    ...(dataStatus !== undefined ? { dataStatus } : {}),
    dataFieldTypes,
    dataFieldsTruncated: rawDataKeys.length > MAX_DIAGNOSTIC_KEYS,
    issues: safeIssues,
    issuesTruncated: issues.length > MAX_DIAGNOSTIC_ISSUES,
  };
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}

export function createChapaClient(options: ChapaClientOptions = {}): ChapaClient {
  const baseUrl = (options.baseUrl ?? CHAPA_API_V2_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  const getPrivateKey = (): string => {
    const key = options.privateKey !== undefined ? options.privateKey : env.CHAPA_PRIVATE_KEY;
    if (!key || !key.trim()) {
      throw new AppError(
        503,
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Payment gateway credentials are not configured on the server.'
      );
    }
    return key.trim();
  };

  async function requestJsonWithStatus(
    operation: 'hosted_checkout' | 'verify_payment',
    path: string,
    init: RequestInit
  ): Promise<{ httpStatus: number; body: unknown }> {
    const privateKey = getPrivateKey();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: {
          ...((init.headers as Record<string, string> | undefined) ?? {}),
          Authorization: `Bearer ${privateKey}`,
        },
        signal: controller.signal,
      });

      let parsedBody: unknown;
      try {
        parsedBody = await response.json();
      } catch {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment provider returned a malformed response.'
        );
      }

      if (!response.ok) {
        if (env.NODE_ENV !== 'test') {
          const safeErrorInfo = extractSafeChapaErrorInfo(parsedBody);
          console.error('Chapa API v2 HTTP error:', {
            operation,
            status: response.status,
            ...safeErrorInfo,
          });
        }
        throw new ChapaGatewayError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment provider could not complete the request.',
          operation === 'verify_payment' && response.status === 404
            ? 'provider_not_found'
            : 'http_error',
          { httpStatus: response.status }
        );
      }

      return { httpStatus: response.status, body: parsedBody };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (isAbortError(err)) {
        if (env.NODE_ENV !== 'test') {
          console.error('Chapa API v2 request timeout:', { operation, timeoutMs });
        }
        throw new AppError(
          504,
          'PAYMENT_GATEWAY_TIMEOUT',
          'Payment provider request timed out.'
        );
      }
      if (env.NODE_ENV !== 'test') {
        console.error('Chapa API v2 network error:', {
          operation,
          message: err instanceof Error ? err.message : 'Unknown error',
        });
      }
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_ERROR',
        'Unable to reach the payment provider.'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function requestJson(
    operation: 'hosted_checkout' | 'verify_payment',
    path: string,
    init: RequestInit
  ): Promise<unknown> {
    const { body } = await requestJsonWithStatus(operation, path, init);
    return body;
  }

  return {
    async createHostedCheckout(
      input: ChapaHostedCheckoutInput
    ): Promise<ChapaHostedCheckoutResult> {
      if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 100) {
        throw new AppError(
          400,
          'INVALID_PAYMENT_AMOUNT',
          'Order total must be at least 1.00 ETB (100 minor units) for Chapa checkout.'
        );
      }

      const payload: Record<string, unknown> = {
        amount: input.amountMinor,
        currency: input.currency,
        merchant_reference: input.merchantReference,
        customer: {
          first_name: input.customer.firstName,
          last_name: input.customer.lastName,
          email: input.customer.email,
          ...(input.customer.phoneNumber ? { phone_number: input.customer.phoneNumber } : {}),
        },
        ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
        ...(input.returnUrl ? { return_url: input.returnUrl } : {}),
        ...(input.meta ? { meta: input.meta } : {}),
      };

      const raw = await requestJson('hosted_checkout', '/payments/hosted', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify(payload),
      });

      const parsed = chapaHostedResponseSchema.safeParse(raw);
      if (!parsed.success || parsed.data.status.toLowerCase() !== 'success') {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment provider returned an unexpected checkout response.'
        );
      }

      return {
        checkoutUrl: parsed.data.data.checkout_url,
        createdAt: parsed.data.data.created_at ?? null,
      };
    },

    async verifyPayment(reference: string): Promise<ChapaVerifyPaymentResult> {
      const encodedRef = encodeURIComponent(reference.trim());
      const { httpStatus, body: raw } = await requestJsonWithStatus(
        'verify_payment',
        `/payments/${encodedRef}/verify`,
        {
          method: 'GET',
        }
      );

      const parsed = chapaVerifyResponseSchema.safeParse(raw);
      if (!parsed.success || parsed.data.status.toLowerCase() !== 'success') {
        if (env.NODE_ENV !== 'test') {
          const reason = !parsed.success
            ? 'schema_validation_failed'
            : 'non_success_envelope_status';
          const diagnostic = buildSafeVerifyDiagnosticSummary(
            httpStatus,
            raw,
            reason,
            parsed.success ? [] : parsed.error.issues
          );
          console.error('Chapa API v2 unexpected verification response:', diagnostic);
        }
        throw new ChapaGatewayError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment provider returned an unexpected verification response.',
          'malformed_response',
          { httpStatus }
        );
      }

      const data = parsed.data.data;
      const mappedStatus = mapChapaVerificationStatus(data.status);
      const failureReason =
        data.failure_reason ??
        data.reason ??
        (mappedStatus === 'failed'
          ? 'Payment failed at provider.'
          : mappedStatus === 'cancelled'
            ? 'Payment was cancelled.'
            : null);

      return {
        chapaReference: data.chapa_reference ?? null,
        merchantReference: data.merchant_reference,
        amountMinor: data.amount,
        serviceFeeMinor: data.service_fee ?? 0,
        currency: data.currency.toUpperCase(),
        providerStatus: data.status,
        mappedStatus,
        paymentMethod: data.payment_method ?? null,
        processorReference: data.processor_reference ?? null,
        failureReason,
        rawPayload:
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : {},
      };
    },
  };
}
