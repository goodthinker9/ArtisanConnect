import { z } from 'zod';

const safeReturnUrlSchema = z
  .string()
  .trim()
  .min(1, 'Return URL cannot be empty.')
  .max(500, 'Return URL cannot exceed 500 characters.')
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        parsed.hostname.length > 0
      );
    } catch {
      return false;
    }
  }, 'Return URL must be a valid https:// URL.');

function createMinorUnitsSchema(allowZero: boolean) {
  const boundLabel = allowZero ? 'a non-negative' : 'a positive';

  return z.union([z.number(), z.string()]).transform((val, ctx) => {
    let parsed: number;
    if (typeof val === 'number') {
      if (!Number.isSafeInteger(val) || (allowZero ? val < 0 : val <= 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Amount must be ${boundLabel} integer in minor units.`,
        });
        return z.NEVER;
      }
      parsed = val;
    } else {
      const trimmed = val.trim();
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Amount string must contain only digits representing minor units.',
        });
        return z.NEVER;
      }
      parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || (allowZero ? parsed < 0 : parsed <= 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Amount must be ${boundLabel} safe integer in minor units.`,
        });
        return z.NEVER;
      }
    }
    return parsed;
  });
}

export const positiveMinorUnitsSchema = createMinorUnitsSchema(false);
export const nonNegativeMinorUnitsSchema = createMinorUnitsSchema(true);

export const initiatePaymentSchema = z
  .object({
    order_id: z.string().uuid('Order ID must be a valid UUID.'),
    idempotency_key: z
      .string()
      .trim()
      .min(1, 'Idempotency key must be between 1 and 128 characters.')
      .max(128, 'Idempotency key must be between 1 and 128 characters.')
      .optional(),
    return_url: safeReturnUrlSchema.optional(),
  })
  .strict();

export const txRefParamSchema = z.object({
  txRef: z
    .string()
    .trim()
    .min(1, 'Transaction reference is required.')
    .max(64, 'Transaction reference cannot exceed 64 characters.')
    .regex(
      /^[A-Za-z0-9_-]+$/,
      'Transaction reference contains unsupported characters.'
    ),
});

export const chapaWebhookPayloadSchema = z
  .object({
    webhook_type: z.literal('payment'),
    event: z.enum([
      'payment.success',
      'payment.failed',
      'payment.cancelled',
      'payment.pending',
    ]),
    status: z.string().trim().min(1, 'Webhook status is required.'),
    currency: z.string().trim().min(3).max(3),
    amount: positiveMinorUnitsSchema,
    merchant_reference: z
      .string()
      .trim()
      .min(1, 'merchant_reference is required.')
      .max(64, 'merchant_reference cannot exceed 64 characters.')
      .regex(/^[A-Za-z0-9_-]+$/, 'merchant_reference format is invalid.'),
    chapa_reference: z.string().trim().min(1).max(128).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .passthrough();

export type InitiatePaymentInput = z.infer<typeof initiatePaymentSchema>;
export type TxRefParam = z.infer<typeof txRefParamSchema>;
export type ChapaWebhookPayload = z.infer<typeof chapaWebhookPayloadSchema>;
