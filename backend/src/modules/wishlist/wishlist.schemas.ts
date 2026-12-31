import { z } from 'zod';

export const wishlistProductIdParamSchema = z.strictObject({
  productId: z.string().uuid('Product ID must be a valid UUID.'),
});

export type WishlistProductIdParam = z.infer<typeof wishlistProductIdParamSchema>;
