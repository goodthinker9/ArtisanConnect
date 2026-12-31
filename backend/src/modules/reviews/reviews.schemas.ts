import { z } from 'zod';

const uuidSchema = z.string().uuid('Must be a valid UUID.');

const trimmedNullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters.`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable();

export const productIdParamSchema = z.strictObject({
  productId: uuidSchema,
});

export const reviewIdParamSchema = z.strictObject({
  reviewId: uuidSchema,
});

export const listProductReviewsQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const createReviewSchema = z.strictObject({
  order_item_id: uuidSchema,
  rating: z
    .number()
    .int('Rating must be an integer.')
    .min(1, 'Rating must be between 1 and 5.')
    .max(5, 'Rating must be between 1 and 5.'),
  title: trimmedNullableText(120, 'Title').optional(),
  comment: trimmedNullableText(1500, 'Comment').optional(),
});

export const updateReviewSchema = z
  .strictObject({
    rating: z
      .number()
      .int('Rating must be an integer.')
      .min(1, 'Rating must be between 1 and 5.')
      .max(5, 'Rating must be between 1 and 5.')
      .optional(),
    title: trimmedNullableText(120, 'Title').optional(),
    comment: trimmedNullableText(1500, 'Comment').optional(),
  })
  .refine(
    (data) =>
      data.rating !== undefined ||
      data.title !== undefined ||
      data.comment !== undefined,
    { message: 'At least one editable field (rating, title, or comment) is required.' }
  );

export type ListProductReviewsQuery = z.infer<typeof listProductReviewsQuerySchema>;
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
