import { z } from 'zod';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ADMIN_TARGET_ORDER_STATUSES = [
  'processing',
  'shipped',
  'delivered',
] as const;

export type AdminTargetOrderStatus = (typeof ADMIN_TARGET_ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'initiated',
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'refunded',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const orderIdParamSchema = z.object({
  id: z.string().uuid('Order ID must be a valid UUID.'),
});

export const adminOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  payment_status: z.enum(PAYMENT_STATUSES).optional(),
  requires_refund_review: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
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

const optionalNotesSchema = z
  .string()
  .trim()
  .max(500, 'Notes cannot exceed 500 characters.')
  .transform((val) => (val.length === 0 ? null : val))
  .nullable()
  .optional();

export const transitionOrderStatusSchema = z
  .object({
    target_status: z.enum(ADMIN_TARGET_ORDER_STATUSES),
    notes: optionalNotesSchema,
  })
  .strict();

export const cancelOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters.')
      .max(500, 'Cancellation reason cannot exceed 500 characters.'),
    notes: optionalNotesSchema,
  })
  .strict();

export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
export type TransitionOrderStatusInput = z.infer<typeof transitionOrderStatusSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
