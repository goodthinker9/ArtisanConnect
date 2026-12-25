import crypto from 'crypto';
import { PoolClient } from 'pg';

import { withAuthenticatedUser, withServiceRolePaymentTransaction } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { ChapaClient, ChapaGatewayError, createChapaClient } from './chapa.client';
import {
  chapaWebhookPayloadSchema,
  InitiatePaymentInput,
} from './payments.schemas';

export interface PaymentsServiceDeps {
  chapaClient?: ChapaClient;
  webhookSecret?: string;
}

export interface InitiatePaymentResult {
  payment_id: string;
  order_id: string;
  order_reference: string;
  tx_ref: string;
  provider: string;
  amount_etb: number;
  amount_minor: number;
  currency: string;
  payment_status: string;
  checkout_url: string;
  is_replay: boolean;
  created_at: string;
}

export interface VerifyPaymentResult {
  payment_id: string;
  order_id: string;
  order_reference: string;
  order_status: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: number;
  amount_minor: number;
  currency: string;
  payment_status: string;
  is_server_verified: boolean;
  verified_at: string | null;
  requires_refund_review: boolean;
  refund_review_reason: string | null;
  outcome: string;
}

export interface ChapaWebhookResult {
  received: true;
  tx_ref: string;
  payment_status: string;
  order_status: string;
  outcome: string;
  requires_refund_review: boolean;
}

interface InitiateRpcRow {
  payment_id: string;
  order_id: string;
  order_reference: string;
  tx_ref: string;
  provider: string;
  amount_etb: string | number;
  amount_minor: string | number;
  currency: string;
  payment_status: string;
  idempotency_key: string | null;
  is_replay: boolean;
  customer_full_name: string | null;
  customer_email: string;
  customer_phone_number: string | null;
  created_at: string;
}

interface RecordVerifiedRpcRow {
  payment_id: string;
  order_id: string;
  order_reference: string;
  order_status: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: string | number;
  amount_minor: string | number;
  currency: string;
  payment_status: string;
  is_server_verified: boolean;
  verified_at: string | null;
  requires_refund_review: boolean;
  refund_review_reason: string | null;
  outcome: string;
}

interface StoredPaymentLookupRow {
  id: string;
  order_id: string;
  order_reference: string;
  order_status: string;
  provider?: string;
  tx_ref: string;
  provider_reference: string | null;
  amount_etb: string | number;
  currency: string;
  payment_status: string;
  is_server_verified: boolean;
  verified_at: string | null;
  requires_refund_review: boolean;
  refund_review_reason: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function etbToMinorUnits(amountEtb: string | number): number {
  const normalized =
    typeof amountEtb === 'number' ? amountEtb.toFixed(2) : amountEtb.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) {
    throw new AppError(
      500,
      'INVALID_PAYMENT_AMOUNT',
      'Stored payment amount format is invalid.'
    );
  }
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = whole * 100 + frac;
  if (!Number.isSafeInteger(minor) || minor <= 0) {
    throw new AppError(
      500,
      'INVALID_PAYMENT_AMOUNT',
      'Stored payment amount is out of range.'
    );
  }
  return minor;
}

function splitFullName(fullName: string | null | undefined): {
  firstName: string;
  lastName: string;
} {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) {
    return { firstName: 'Customer', lastName: 'Account' };
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: 'Customer' };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

function logDbError(operation: string, err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string };
  console.error(`Database error during ${operation}:`, {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
}

async function runPaymentNotificationSavepoint(
  client: PoolClient,
  paymentId: string,
  fnName: 'notify_payment_succeeded' | 'notify_payment_failed' | 'notify_refund_review',
  savepointName: string
): Promise<void> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await client.query(`SELECT public.${fnName}($1::uuid)`, [paymentId]);
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Payment notification failed (best-effort):', {
      paymentId,
      function: fnName,
      code: dbErr?.code ?? null,
    });
  }
}

async function runOrderNotificationSavepoint(
  client: PoolClient,
  orderId: string,
  fnName: 'notify_order_paid_to_artisans',
  savepointName: string
): Promise<void> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await client.query(`SELECT public.${fnName}($1::uuid)`, [orderId]);
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Order notification failed (best-effort):', {
      orderId,
      function: fnName,
      code: dbErr?.code ?? null,
    });
  }
}

function logReconciliationMismatch(
  code:
    | 'PAYMENT_REFERENCE_MISMATCH'
    | 'PAYMENT_CURRENCY_MISMATCH'
    | 'PAYMENT_AMOUNT_MISMATCH',
  details: {
    txRef: string;
    expectedMinor: number;
    reportedMinor: number;
    serviceFeeMinor: number;
    expectedCurrency: string;
    reportedCurrency: string;
  }
): void {
  if (env.NODE_ENV === 'test') {
    return;
  }
  console.error('Chapa payment reconciliation mismatch:', {
    code,
    txRef: details.txRef,
    expectedMinor: details.expectedMinor,
    reportedMinor: details.reportedMinor,
    serviceFeeMinor: details.serviceFeeMinor,
    expectedCurrency: details.expectedCurrency,
    reportedCurrency: details.reportedCurrency,
  });
}

function isReconciledMinorAmount(
  expectedMinor: number,
  reportedMinor: number,
  serviceFeeMinor: number
): boolean {
  if (
    !Number.isSafeInteger(expectedMinor) ||
    expectedMinor <= 0 ||
    !Number.isSafeInteger(reportedMinor) ||
    reportedMinor <= 0 ||
    !Number.isSafeInteger(serviceFeeMinor) ||
    serviceFeeMinor < 0
  ) {
    return false;
  }

  if (serviceFeeMinor === 0) {
    return reportedMinor === expectedMinor;
  }

  return (
    serviceFeeMinor < reportedMinor &&
    reportedMinor - serviceFeeMinor === expectedMinor
  );
}

function mapPaymentRpcError(err: unknown): AppError | null {
  const pgErr = err as { code?: string; message?: string; constraint?: string };
  if (!pgErr || typeof pgErr.code !== 'string') {
    return null;
  }

  if (pgErr.code === '23505') {
    if (
      pgErr.constraint === 'uq_payments_order_idempotency' ||
      pgErr.constraint === 'uq_payments_one_active_per_order'
    ) {
      return new AppError(
        409,
        'ACTIVE_PAYMENT_EXISTS',
        'An active payment attempt already exists for this order.'
      );
    }
    if (pgErr.constraint === 'idx_payments_one_succeeded_per_order') {
      return new AppError(
        409,
        'ORDER_ALREADY_PAID',
        'This order has already been paid.'
      );
    }
    if (pgErr.constraint === 'uq_payments_provider_reference') {
      return new AppError(
        409,
        'PAYMENT_REFERENCE_CONFLICT',
        'Provider transaction reference is already associated with another payment.'
      );
    }
    return new AppError(409, 'CONFLICT', 'Payment conflict occurred.');
  }

  if (pgErr.code !== 'P0001') {
    return null;
  }

  const msg = pgErr.message ?? '';

  if (msg.includes('Authentication is required')) {
    return new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (msg.includes('Account is ')) {
    return new AppError(403, 'ACCOUNT_INACTIVE', msg);
  }
  if (msg.includes('Only customer accounts')) {
    return new AppError(403, 'FORBIDDEN_ROLE', msg);
  }
  if (msg.includes('Order not found for customer')) {
    return new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }
  if (
    msg.includes('Order has already been paid') ||
    msg.includes('already has a verified successful payment')
  ) {
    return new AppError(409, 'ORDER_ALREADY_PAID', 'This order has already been paid.');
  }
  if (
    msg.includes('not eligible for payment') ||
    msg.includes('Cannot confirm payment for order')
  ) {
    return new AppError(409, 'ORDER_NOT_ELIGIBLE_FOR_PAYMENT', msg);
  }
  if (msg.includes('An active payment attempt')) {
    return new AppError(
      409,
      'ACTIVE_PAYMENT_EXISTS',
      'An active payment attempt is already in progress for this order.'
    );
  }
  if (
    msg.includes('Idempotency key') ||
    msg.includes('Order ID is required') ||
    msg.includes('Order total must be greater than zero') ||
    msg.includes('Unsupported order currency')
  ) {
    return new AppError(400, 'VALIDATION_ERROR', msg);
  }
  if (msg.includes('Payment not found') || msg.includes('does not belong to expected order')) {
    return new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
  }
  if (msg.includes('Verified amount mismatch')) {
    return new AppError(502, 'PAYMENT_AMOUNT_MISMATCH', msg);
  }
  if (msg.includes('Currency mismatch')) {
    return new AppError(502, 'PAYMENT_CURRENCY_MISMATCH', msg);
  }
  if (msg.includes('Provider reference mismatch')) {
    return new AppError(409, 'PAYMENT_REFERENCE_CONFLICT', msg);
  }

  return null;
}

function formatVerifyResult(row: RecordVerifiedRpcRow): VerifyPaymentResult {
  return {
    payment_id: row.payment_id,
    order_id: row.order_id,
    order_reference: row.order_reference,
    order_status: row.order_status,
    tx_ref: row.tx_ref,
    provider_reference: row.is_server_verified ? row.provider_reference : null,
    amount_etb: Number(row.amount_etb),
    amount_minor: Number(row.amount_minor),
    currency: row.currency.trim(),
    payment_status: row.payment_status,
    is_server_verified: row.is_server_verified,
    verified_at: row.verified_at,
    requires_refund_review: row.requires_refund_review,
    refund_review_reason: row.refund_review_reason,
    outcome: row.outcome,
  };
}

function resolveChapaClient(deps?: PaymentsServiceDeps): ChapaClient {
  return deps?.chapaClient ?? createChapaClient();
}

function resolveWebhookSecret(deps?: PaymentsServiceDeps): string {
  const secret =
    deps?.webhookSecret !== undefined ? deps.webhookSecret : env.CHAPA_WEBHOOK_SECRET;
  if (!secret || !secret.trim()) {
    throw new AppError(
      503,
      'WEBHOOK_SECRET_NOT_CONFIGURED',
      'Payment webhook verification is not configured on the server.'
    );
  }
  return secret.trim();
}

export async function initiateCustomerOrderPayment(
  customerId: string,
  input: InitiatePaymentInput,
  deps?: PaymentsServiceDeps
): Promise<InitiatePaymentResult> {
  const paymentAttempt = await withAuthenticatedUser(customerId, async (client) => {
    try {
      const rpcRes = await client.query<InitiateRpcRow>(
        `SELECT payment_id,
                order_id,
                order_reference,
                tx_ref,
                provider,
                amount_etb,
                amount_minor,
                currency,
                payment_status,
                idempotency_key,
                is_replay,
                customer_full_name,
                customer_email,
                customer_phone_number,
                created_at
         FROM public.initiate_order_payment($1::uuid, $2::text)`,
        [input.order_id, input.idempotency_key ?? null]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to initiate payment.');
      }
      return row;
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapPaymentRpcError(err);
      if (mapped) throw mapped;
      logDbError('initiateCustomerOrderPayment', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to initiate payment.');
    }
  });

  if (
    paymentAttempt.payment_status === 'failed' ||
    paymentAttempt.payment_status === 'cancelled' ||
    paymentAttempt.payment_status === 'refunded'
  ) {
    throw new AppError(
      409,
      'PAYMENT_ATTEMPT_ENDED',
      `This payment attempt is already ${paymentAttempt.payment_status}. Please retry with a new idempotency key.`
    );
  }

  const currency = paymentAttempt.currency.trim().toUpperCase();
  if (currency !== 'ETB') {
    throw new AppError(400, 'INVALID_PAYMENT_CURRENCY', 'Only ETB payments are supported.');
  }

  const amountMinor = etbToMinorUnits(paymentAttempt.amount_etb);
  const chapaClient = resolveChapaClient(deps);
  const { firstName, lastName } = splitFullName(paymentAttempt.customer_full_name);

  // Use a deterministic attempt-scoped Chapa Idempotency-Key so replays of this
  // initiated tx_ref safely reuse the same provider checkout request.
  const chapaIdempotencyKey = `ac-${paymentAttempt.tx_ref}`;

  const hostedCheckout = await chapaClient.createHostedCheckout({
    amountMinor,
    currency: 'ETB',
    merchantReference: paymentAttempt.tx_ref,
    idempotencyKey: chapaIdempotencyKey,
    customer: {
      firstName,
      lastName,
      email: paymentAttempt.customer_email,
      phoneNumber: paymentAttempt.customer_phone_number,
    },
    returnUrl: input.return_url,
    meta: {
      order_id: paymentAttempt.order_id,
      order_reference: paymentAttempt.order_reference,
    },
  });

  return {
    payment_id: paymentAttempt.payment_id,
    order_id: paymentAttempt.order_id,
    order_reference: paymentAttempt.order_reference,
    tx_ref: paymentAttempt.tx_ref,
    provider: paymentAttempt.provider,
    amount_etb: Number(paymentAttempt.amount_etb),
    amount_minor: amountMinor,
    currency,
    payment_status: paymentAttempt.payment_status,
    checkout_url: hostedCheckout.checkoutUrl,
    is_replay: paymentAttempt.is_replay,
    created_at: paymentAttempt.created_at,
  };
}

async function verifyAndRecordStoredPayment(
  payment: StoredPaymentLookupRow,
  chapaClient: ChapaClient
): Promise<VerifyPaymentResult> {
  if (payment.payment_status === 'succeeded' || payment.payment_status === 'refunded') {
    const expectedMinor = etbToMinorUnits(payment.amount_etb);
    return {
      payment_id: payment.id,
      order_id: payment.order_id,
      order_reference: payment.order_reference,
      order_status: payment.order_status,
      tx_ref: payment.tx_ref,
      provider_reference: payment.is_server_verified ? payment.provider_reference : null,
      amount_etb: Number(payment.amount_etb),
      amount_minor: expectedMinor,
      currency: payment.currency.trim().toUpperCase(),
      payment_status: payment.payment_status,
      is_server_verified: payment.is_server_verified,
      verified_at: payment.verified_at,
      requires_refund_review: payment.requires_refund_review,
      refund_review_reason: payment.refund_review_reason,
      outcome:
        payment.payment_status === 'refunded'
          ? 'already_refunded'
          : payment.requires_refund_review
            ? 'already_verified_refund_review'
            : 'already_verified',
    };
  }

  const verified = await chapaClient.verifyPayment(payment.tx_ref);
  const expectedMinor = etbToMinorUnits(payment.amount_etb);
  const expectedCurrency = payment.currency.trim().toUpperCase();
  const serviceFeeMinor = verified.serviceFeeMinor ?? 0;

  if (verified.merchantReference !== payment.tx_ref) {
    logReconciliationMismatch('PAYMENT_REFERENCE_MISMATCH', {
      txRef: payment.tx_ref,
      expectedMinor,
      reportedMinor: verified.amountMinor,
      serviceFeeMinor,
      expectedCurrency,
      reportedCurrency: verified.currency,
    });
    throw new AppError(
      502,
      'PAYMENT_REFERENCE_MISMATCH',
      'Provider verification reference does not match transaction.'
    );
  }

  if (verified.currency !== expectedCurrency) {
    logReconciliationMismatch('PAYMENT_CURRENCY_MISMATCH', {
      txRef: payment.tx_ref,
      expectedMinor,
      reportedMinor: verified.amountMinor,
      serviceFeeMinor,
      expectedCurrency,
      reportedCurrency: verified.currency,
    });
    throw new AppError(
      502,
      'PAYMENT_CURRENCY_MISMATCH',
      'Provider verification currency does not match order currency.'
    );
  }

  if (!isReconciledMinorAmount(expectedMinor, verified.amountMinor, serviceFeeMinor)) {
    logReconciliationMismatch('PAYMENT_AMOUNT_MISMATCH', {
      txRef: payment.tx_ref,
      expectedMinor,
      reportedMinor: verified.amountMinor,
      serviceFeeMinor,
      expectedCurrency,
      reportedCurrency: verified.currency,
    });
    throw new AppError(
      502,
      'PAYMENT_AMOUNT_MISMATCH',
      'Provider verification amount does not match order total.'
    );
  }

  if (verified.mappedStatus === 'succeeded' && !verified.chapaReference?.trim()) {
    throw new AppError(
      502,
      'PAYMENT_GATEWAY_ERROR',
      'Payment provider returned an unexpected verification response.'
    );
  }

  const isServerVerifiedSuccess = verified.mappedStatus === 'succeeded';
  const verifiedAtIso = isServerVerifiedSuccess ? new Date().toISOString() : null;

  return withServiceRolePaymentTransaction(async (client) => {
    try {
      const rpcRes = await client.query<RecordVerifiedRpcRow>(
        `SELECT payment_id,
                order_id,
                order_reference,
                order_status,
                tx_ref,
                provider_reference,
                amount_etb,
                amount_minor,
                currency,
                payment_status,
                is_server_verified,
                verified_at,
                requires_refund_review,
                refund_review_reason,
                outcome
         FROM public.record_verified_payment_result(
           $1::text,
           $2::text,
           $3::bigint,
           $4::text,
           $5::text,
           $6::boolean,
           $7::timestamptz,
           $8::text,
           $9::jsonb,
           $10::uuid
         )`,
        [
          payment.tx_ref,
          verified.mappedStatus,
          expectedMinor,
          verified.currency,
          verified.chapaReference,
          isServerVerifiedSuccess,
          verifiedAtIso,
          verified.failureReason,
          JSON.stringify(verified.rawPayload),
          payment.order_id,
        ]
      );

      const row = rpcRes.rows[0];
      if (!row) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to record verified payment result.');
      }

      if (row.outcome === 'confirmed') {
        await runPaymentNotificationSavepoint(
          client,
          row.payment_id,
          'notify_payment_succeeded',
          'sp_notify_payment_succeeded'
        );
        await runOrderNotificationSavepoint(
          client,
          row.order_id,
          'notify_order_paid_to_artisans',
          'sp_notify_order_paid_to_artisans'
        );
      } else if (row.outcome === 'failed') {
        await runPaymentNotificationSavepoint(
          client,
          row.payment_id,
          'notify_payment_failed',
          'sp_notify_payment_failed'
        );
      } else if (row.outcome === 'flagged_for_refund_review') {
        await runPaymentNotificationSavepoint(
          client,
          row.payment_id,
          'notify_payment_succeeded',
          'sp_notify_payment_succeeded'
        );
        await runPaymentNotificationSavepoint(
          client,
          row.payment_id,
          'notify_refund_review',
          'sp_notify_refund_review'
        );
      }

      return formatVerifyResult(row);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapPaymentRpcError(err);
      if (mapped) throw mapped;
      logDbError('recordVerifiedPaymentResult', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to record verified payment result.');
    }
  });
}

export async function verifyCustomerPayment(
  customerId: string,
  txRef: string,
  deps?: PaymentsServiceDeps
): Promise<VerifyPaymentResult> {
  const payment = await withAuthenticatedUser(customerId, async (client) => {
    try {
      // Explicit allowlist: NEVER select raw_verification_payload.
      const res = await client.query<StoredPaymentLookupRow>(
        `SELECT p.id,
                p.order_id,
                o.order_reference,
                o.order_status,
                p.tx_ref,
                p.provider_reference,
                p.amount_etb,
                p.currency,
                p.payment_status,
                p.is_server_verified,
                p.verified_at,
                p.requires_refund_review,
                p.refund_review_reason
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
         WHERE p.tx_ref = $1
           AND p.customer_id = $2`,
        [txRef, customerId]
      );
      return res.rows[0] ?? null;
    } catch (err) {
      logDbError('loadCustomerPaymentForVerify', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to load payment transaction.');
    }
  });

  if (!payment) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
  }

  return verifyAndRecordStoredPayment(payment, resolveChapaClient(deps));
}

/**
 * Narrow reusable admin re-verification entry point.
 * Enforces active-admin lookup under RLS (`withAuthenticatedUser`), checks
 * provider === 'chapa' before external I/O, delegates server-to-server Chapa
 * verification + trusted `service_role` reconciliation to `verifyAndRecordStoredPayment`,
 * and maps provider 404 / unsupported statuses safely without mutating the DB.
 */
export async function reverifyPaymentForAdmin(
  adminUserId: string,
  paymentId: string,
  deps?: PaymentsServiceDeps
): Promise<VerifyPaymentResult> {
  if (!UUID_REGEX.test(adminUserId) || !UUID_REGEX.test(paymentId)) {
    throw new AppError(400, 'INVALID_INPUT_FORMAT', 'Invalid identifier format.');
  }

  const payment = await withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const adminCheck = await client.query<{ role: string; account_status: string }>(
        `SELECT role, account_status FROM public.users WHERE id = $1`,
        [adminUserId]
      );
      const actor = adminCheck.rows[0];
      if (!actor) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authenticated user profile does not exist.');
      }
      if (actor.account_status !== 'active') {
        throw new AppError(
          403,
          'ACCOUNT_INACTIVE',
          `Account is ${actor.account_status} and cannot re-verify payments.`
        );
      }
      if (actor.role !== 'admin') {
        throw new AppError(
          403,
          'FORBIDDEN_ROLE',
          'Only active administrator accounts can re-verify payments.'
        );
      }

      // Explicit allowlist: NEVER select raw_verification_payload or idempotency_key.
      const res = await client.query<StoredPaymentLookupRow>(
        `SELECT p.id,
                p.order_id,
                o.order_reference,
                o.order_status,
                p.provider,
                p.tx_ref,
                p.provider_reference,
                p.amount_etb,
                p.currency,
                p.payment_status,
                p.is_server_verified,
                p.verified_at,
                p.requires_refund_review,
                p.refund_review_reason
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
         WHERE p.id = $1`,
        [paymentId]
      );
      return res.rows[0] ?? null;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('loadAdminPaymentForReverify', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to load payment transaction.');
    }
  });

  if (!payment) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
  }

  if ((payment.provider ?? '').trim().toLowerCase() !== 'chapa') {
    throw new AppError(
      409,
      'UNSUPPORTED_PAYMENT_PROVIDER',
      'Only Chapa payment attempts can be re-verified against the payment gateway.'
    );
  }

  try {
    return await verifyAndRecordStoredPayment(payment, resolveChapaClient(deps));
  } catch (err) {
    if (err instanceof ChapaGatewayError) {
      if (err.reason === 'provider_not_found') {
        throw new AppError(
          404,
          'PROVIDER_PAYMENT_NOT_FOUND',
          'Transaction reference was not found at Chapa yet. No payment status change was recorded.'
        );
      }
      if (err.reason === 'unsupported_provider_status') {
        throw new AppError(
          502,
          'UNSUPPORTED_PROVIDER_STATUS',
          'Chapa returned a transaction status that requires manual review. No local payment status change was recorded.',
          err.providerStatus ? { provider_status: err.providerStatus } : undefined
        );
      }
    }
    throw err;
  }
}

export interface ChapaWebhookSignatureHeaders {
  xChapaSignature?: string;
  chapaSignature?: string;
}

function constantTimeHexDigestEquals(
  providedSignature: string | undefined,
  expectedDigest: Buffer
): boolean {
  if (!providedSignature) {
    return false;
  }

  const trimmedSig = providedSignature.trim();
  if (!/^[0-9a-f]{64}$/i.test(trimmedSig)) {
    return false;
  }

  const providedDigest = Buffer.from(trimmedSig, 'hex');
  if (expectedDigest.length !== providedDigest.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

/**
 * Verifies documented Chapa webhook signature headers independently:
 * - `x-chapa-signature`: HMAC-SHA256(key = CHAPA_WEBHOOK_SECRET, message = exact raw HTTP body)
 * - `chapa-signature`: HMAC-SHA256(key = CHAPA_WEBHOOK_SECRET, message = CHAPA_WEBHOOK_SECRET)
 * Accepts the request if at least one supplied documented header is valid.
 */
export function verifyChapaWebhookSignature(
  rawBody: Buffer,
  signatures: ChapaWebhookSignatureHeaders | string | undefined,
  webhookSecret: string
): boolean {
  if (!Buffer.isBuffer(rawBody) || !webhookSecret) {
    return false;
  }

  const headers: ChapaWebhookSignatureHeaders =
    typeof signatures === 'string' || signatures === undefined
      ? { xChapaSignature: signatures }
      : signatures;

  const hasXChapa = headers.xChapaSignature !== undefined;
  const hasChapa = headers.chapaSignature !== undefined;
  if (!hasXChapa && !hasChapa) {
    return false;
  }

  let isXChapaValid = false;
  if (hasXChapa) {
    const expectedRawBodyDigest = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest();
    isXChapaValid = constantTimeHexDigestEquals(
      headers.xChapaSignature,
      expectedRawBodyDigest
    );
  }

  let isChapaValid = false;
  if (hasChapa) {
    const expectedSecretDigest = crypto
      .createHmac('sha256', webhookSecret)
      .update(webhookSecret, 'utf8')
      .digest();
    isChapaValid = constantTimeHexDigestEquals(
      headers.chapaSignature,
      expectedSecretDigest
    );
  }

  return isXChapaValid || isChapaValid;
}

export async function handleChapaWebhook(
  rawBody: Buffer,
  signatures: ChapaWebhookSignatureHeaders | string | undefined,
  deps?: PaymentsServiceDeps
): Promise<ChapaWebhookResult> {
  const webhookSecret = resolveWebhookSecret(deps);

  if (!verifyChapaWebhookSignature(rawBody, signatures, webhookSecret)) {
    throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Malformed JSON webhook payload.');
  }

  const payload = chapaWebhookPayloadSchema.parse(parsedJson);

  const storedPayment = await withServiceRolePaymentTransaction(async (client) => {
    try {
      const res = await client.query<StoredPaymentLookupRow>(
        `SELECT p.id,
                p.order_id,
                o.order_reference,
                o.order_status,
                p.tx_ref,
                p.provider_reference,
                p.amount_etb,
                p.currency,
                p.payment_status,
                p.is_server_verified,
                p.verified_at,
                p.requires_refund_review,
                p.refund_review_reason
         FROM public.payments p
         JOIN public.orders o ON o.id = p.order_id
         WHERE p.tx_ref = $1`,
        [payload.merchant_reference]
      );
      return res.rows[0] ?? null;
    } catch (err) {
      logDbError('loadPaymentForWebhook', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to correlate payment transaction.');
    }
  });

  if (!storedPayment) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
  }

  const result = await verifyAndRecordStoredPayment(
    storedPayment,
    resolveChapaClient(deps)
  );

  return {
    received: true,
    tx_ref: result.tx_ref,
    payment_status: result.payment_status,
    order_status: result.order_status,
    outcome: result.outcome,
    requires_refund_review: result.requires_refund_review,
  };
}
