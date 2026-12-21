import { z } from 'zod';

import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import {
  nonNegativeMinorUnitsSchema,
  positiveMinorUnitsSchema,
} from './payments.schemas';

export const CHAPA_API_V2_BASE_URL = 'https://api.chapa.global/v2';
const DEFAULT_TIMEOUT_MS = 15_000;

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
  chapaReference: string;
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

const chapaVerifyResponseSchema = z.object({
  status: z.string().trim(),
  message: z.string().optional(),
  data: z.object({
    chapa_reference: z.string().trim().min(1, 'Missing chapa_reference in verification response.'),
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

  throw new AppError(
    502,
    'PAYMENT_GATEWAY_ERROR',
    'Payment provider returned an unsupported transaction status.'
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

  async function requestJson(
    operation: 'hosted_checkout' | 'verify_payment',
    path: string,
    init: RequestInit
  ): Promise<unknown> {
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
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment provider could not complete the request.'
        );
      }

      return parsedBody;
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
      const raw = await requestJson('verify_payment', `/payments/${encodedRef}/verify`, {
        method: 'GET',
      });

      const parsed = chapaVerifyResponseSchema.safeParse(raw);
      if (!parsed.success || parsed.data.status.toLowerCase() !== 'success') {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment provider returned an unexpected verification response.'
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
        chapaReference: data.chapa_reference,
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
