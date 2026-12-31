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

const phoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+?[0-9\s()-]{9,20}$/,
    'Phone number must contain 9-20 digits or valid phone characters.'
  );

export const orderIdParamSchema = z.object({
  id: z.string().uuid('Order ID must be a valid UUID.'),
});

export const inlineDeliveryAddressSchema = z
  .object({
    recipient_name: z
      .string()
      .trim()
      .min(2, 'Recipient name must be at least 2 characters.')
      .max(120, 'Recipient name cannot exceed 120 characters.'),
    phone_number: phoneSchema,
    region: z
      .string()
      .trim()
      .min(2, 'Region must be at least 2 characters.')
      .max(80, 'Region cannot exceed 80 characters.'),
    city: z
      .string()
      .trim()
      .min(2, 'City must be at least 2 characters.')
      .max(80, 'City cannot exceed 80 characters.'),
    street_address: z
      .string()
      .trim()
      .min(5, 'Detailed delivery address must be at least 5 characters.')
      .max(250, 'Detailed delivery address cannot exceed 250 characters.'),
    delivery_instructions: z
      .union([
        z
          .string()
          .trim()
          .max(300, 'Delivery instructions cannot exceed 300 characters.'),
        z.null(),
      ])
      .optional(),
  })
  .strict();

export const createCustomerOrderSchema = z
  .object({
    address_id: z.string().uuid('address_id must be a valid UUID.').optional(),
    delivery_address: inlineDeliveryAddressSchema.optional(),
    idempotency_key: z
      .string()
      .trim()
      .min(1, 'Idempotency key must be between 1 and 128 characters.')
      .max(128, 'Idempotency key must be between 1 and 128 characters.')
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasAddressId = data.address_id !== undefined;
    const hasInlineAddress = data.delivery_address !== undefined;

    if (hasAddressId === hasInlineAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasAddressId ? ['delivery_address'] : ['address_id'],
        message: hasAddressId
          ? 'Provide either address_id or delivery_address, not both.'
          : 'Either address_id or delivery_address is required.',
      });
    }
  });

export const customerOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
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

export const cancelCustomerOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(300, 'Cancellation reason cannot exceed 300 characters.')
      .transform((val) => (val.length === 0 ? null : val))
      .nullable()
      .optional(),
  })
  .strict()
  .optional()
  .transform((val) => val ?? {});

export type InlineDeliveryAddressInput = z.infer<typeof inlineDeliveryAddressSchema>;
export type CreateCustomerOrderInput = z.infer<typeof createCustomerOrderSchema>;
export type CustomerOrdersQuery = z.infer<typeof customerOrdersQuerySchema>;
export type CancelCustomerOrderInput = z.infer<typeof cancelCustomerOrderSchema>;
