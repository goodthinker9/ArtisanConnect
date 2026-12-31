import { z } from 'zod';

const uuidSchema = z.string().uuid('Must be a valid UUID.');

export const adminReviewIdParamSchema = z.strictObject({
  reviewId: uuidSchema,
});

export const listAdminReviewsQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  visibility: z.enum(['all', 'visible', 'hidden']).default('all'),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  product_id: uuidSchema.optional(),
  search: z.string().trim().max(100).optional(),
});

export const updateAdminReviewVisibilitySchema = z.strictObject({
  is_visible: z.boolean(),
});

export type ListAdminReviewsQuery = z.infer<typeof listAdminReviewsQuerySchema>;
export type UpdateAdminReviewVisibilityInput = z.infer<
  typeof updateAdminReviewVisibilitySchema
>;
