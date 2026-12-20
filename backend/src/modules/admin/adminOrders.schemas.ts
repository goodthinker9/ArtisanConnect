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

export const orderIdParamSchema = z.object({
  id: z.string().uuid('Order ID must be a valid UUID.'),
});

export const adminOrdersQuerySchema = z.object({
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

export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
