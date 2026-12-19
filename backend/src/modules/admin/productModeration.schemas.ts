import { z } from 'zod';

export const productIdParamSchema = z.object({
  id: z.string().uuid('Product ID must be a valid UUID.'),
});

export const adminProductsQuerySchema = z.object({
  status: z
    .enum(['draft', 'pending', 'published', 'rejected', 'archived'])
    .optional(),
  artisan_profile_id: z.string().uuid('artisan_profile_id must be a valid UUID.').optional(),
  category_id: z.string().uuid('category_id must be a valid UUID.').optional(),
  search: z.string().trim().max(100, 'Search must be at most 100 characters.').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const approveProductSchema = z
  .object({
    review_notes: z
      .string()
      .trim()
      .min(1, 'review_notes cannot be empty.')
      .max(2000, 'review_notes must be at most 2000 characters.')
      .optional(),
  })
  .strict();

export const rejectProductSchema = z
  .object({
    rejection_reason: z
      .string()
      .trim()
      .min(1, 'rejection_reason is required.')
      .max(2000, 'rejection_reason must be at most 2000 characters.'),
    review_notes: z
      .string()
      .trim()
      .min(1, 'review_notes cannot be empty.')
      .max(2000, 'review_notes must be at most 2000 characters.')
      .optional(),
  })
  .strict();

export type AdminProductsQuery = z.infer<typeof adminProductsQuerySchema>;
export type ApproveProductInput = z.infer<typeof approveProductSchema>;
export type RejectProductInput = z.infer<typeof rejectProductSchema>;