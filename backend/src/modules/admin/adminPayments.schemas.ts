import { z } from 'zod';

import { PAYMENT_STATUSES } from './adminOrders.schemas';

export const PAYMENT_PROVIDERS = ['chapa', 'manual_planned', 'other'] as const;

export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

const strictBoolQuerySchema = z
  .enum(['true', 'false'])
  .transform((val) => val === 'true')
  .optional();

export const paymentIdParamSchema = z.object({
  id: z.string().uuid('Payment ID must be a valid UUID.'),
});

export const adminPaymentsQuerySchema = z.object({
  provider: z.enum(PAYMENT_PROVIDERS).optional(),
  payment_status: z.enum(PAYMENT_STATUSES).optional(),
  is_server_verified: strictBoolQuerySchema,
  requires_refund_review: strictBoolQuerySchema,
  search: z
    .string()
    .trim()
    .max(100, 'Search query cannot exceed 100 characters.')
    .transform((val) => (val.length === 0 ? undefined : val))
    .optional(),
  page: z.coerce
    .number()
    .int('Page must be an integer.')
    .min(1, 'Page must be at least 1.')
    .default(1),
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(100, 'Limit cannot exceed 100.')
    .default(20),
});

// Accepts omitted/empty JSON body while strictly rejecting any client-supplied verification fields.
export const reverifyPaymentBodySchema = z.preprocess(
  (val) => (val === undefined ? {} : val),
  z.object({}).strict()
);

// Records an externally completed refund. Both evidence fields are required.
export const refundPaymentBodySchema = z
  .object({
    refund_reference: z
      .string()
      .trim()
      .min(3, 'Refund reference must be at least 3 characters.')
      .max(128, 'Refund reference cannot exceed 128 characters.'),
    refund_notes: z
      .string()
      .trim()
      .min(3, 'Refund notes must be at least 3 characters.')
      .max(500, 'Refund notes cannot exceed 500 characters.'),
  })
  .strict();

export type RefundPaymentInput = z.infer<typeof refundPaymentBodySchema>;

export type AdminPaymentsQuery = z.infer<typeof adminPaymentsQuerySchema>;
