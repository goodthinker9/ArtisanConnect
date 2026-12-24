import { z } from 'zod';

export const FULFILLMENT_STATUSES = [
  'pending',
  'accepted',
  'preparing',
  'ready_for_shipment',
  'rejected',
  'cancelled',
  'fulfilled',
] as const;

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

const optionalNotesSchema = z
  .string()
  .trim()
  .max(500, 'Notes cannot exceed 500 characters.')
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency key must be between 1 and 128 characters.')
  .max(128, 'Idempotency key must be between 1 and 128 characters.')
  .transform((value) => (value.length === 0 ? undefined : value))
  .optional();

export const artisanOrdersQuerySchema = z.object({
  fulfillment_status: z.enum(FULFILLMENT_STATUSES).optional(),
  order_status: z.enum(ORDER_STATUSES).optional(),
  search: z
    .string()
    .trim()
    .max(100, 'Search query cannot exceed 100 characters.')
    .transform((value) => (value.length === 0 ? undefined : value))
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

export const artisanOrderIdParamSchema = z.object({
  orderId: z.string().uuid('Order ID must be a valid UUID.'),
});

export const artisanOrderItemParamsSchema = z.object({
  orderId: z.string().uuid('Order ID must be a valid UUID.'),
  orderItemId: z.string().uuid('Order item ID must be a valid UUID.'),
});

export const artisanFulfillmentActionSchema = z
  .object({
    notes: optionalNotesSchema,
    idempotency_key: idempotencyKeySchema,
  })
  .strict()
  .default({});

export const rejectFulfillmentSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Rejection reason must be between 3 and 500 characters.')
      .max(500, 'Rejection reason must be between 3 and 500 characters.'),
    notes: optionalNotesSchema,
    idempotency_key: idempotencyKeySchema,
  })
  .strict();

export type ArtisanOrdersQuery = z.infer<typeof artisanOrdersQuerySchema>;
export type ArtisanFulfillmentActionInput = z.infer<typeof artisanFulfillmentActionSchema>;
export type RejectFulfillmentInput = z.infer<typeof rejectFulfillmentSchema>;