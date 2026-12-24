import { z } from 'zod';

export const deliveryIdParamSchema = z.object({
  id: z.string().uuid('Delivery ID must be a valid UUID.'),
});

export const orderIdParamSchema = z.object({
  orderId: z.string().uuid('Order ID must be a valid UUID.'),
});

const optionalNotesSchema = z
  .string()
  .trim()
  .max(500, 'Notes cannot exceed 500 characters.')
  .transform((val) => (val.length === 0 ? null : val))
  .nullable()
  .optional();

const optionalLocationSchema = z
  .string()
  .trim()
  .max(255, 'Location cannot exceed 255 characters.')
  .transform((val) => (val.length === 0 ? null : val))
  .nullable()
  .optional();

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency key must be between 1 and 128 characters.')
  .max(128, 'Idempotency key must be between 1 and 128 characters.')
  .optional();

const DELIVERY_EVENT_STATUSES = [
  'pending_assignment',
  'assigned',
  'picked_up',
  'in_transit',
  'out_for_delivery',
  'failed_attempt',
] as const;

export type DeliveryEventStatus = (typeof DELIVERY_EVENT_STATUSES)[number];

export const assignDeliveryBodySchema = z
  .object({
    delivery_partner: z
      .string()
      .trim()
      .max(200, 'Delivery partner cannot exceed 200 characters.')
      .transform((val) => (val.length === 0 ? null : val))
      .nullable()
      .optional(),
    assignment_notes: z
      .string()
      .trim()
      .max(500, 'Assignment notes cannot exceed 500 characters.')
      .transform((val) => (val.length === 0 ? null : val))
      .nullable()
      .optional(),
    idempotency_key: idempotencyKeySchema,
  })
  .strict();

export const recordDeliveryEventBodySchema = z
  .object({
    event_status: z.enum(DELIVERY_EVENT_STATUSES, {
      message: 'Unsupported delivery event status.',
    }),
    location: optionalLocationSchema,
    description: z
      .string()
      .trim()
      .max(500, 'Event description cannot exceed 500 characters.')
      .transform((val) => (val.length === 0 ? null : val))
      .nullable()
      .optional(),
    occurred_at: z.string().datetime({ offset: true }).optional(),
    idempotency_key: idempotencyKeySchema,
  })
  .strict();

export const completeDeliveryBodySchema = z
  .object({
    notes: optionalNotesSchema,
    idempotency_key: idempotencyKeySchema,
  })
  .strict();

export const cancelDeliveryBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'A cancellation reason of at least 3 characters is required.')
      .max(500, 'Cancellation reason cannot exceed 500 characters.'),
    notes: optionalNotesSchema,
  })
  .strict();

export const reopenDeliveryBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'A reopen reason of at least 3 characters is required.')
      .max(500, 'Reopen reason cannot exceed 500 characters.'),
    notes: optionalNotesSchema,
  })
  .strict();

export type AssignDeliveryInput = z.infer<typeof assignDeliveryBodySchema>;
export type RecordDeliveryEventInput = z.infer<typeof recordDeliveryEventBodySchema>;
export type CompleteDeliveryInput = z.infer<typeof completeDeliveryBodySchema>;
export type CancelDeliveryInput = z.infer<typeof cancelDeliveryBodySchema>;
export type ReopenDeliveryInput = z.infer<typeof reopenDeliveryBodySchema>;