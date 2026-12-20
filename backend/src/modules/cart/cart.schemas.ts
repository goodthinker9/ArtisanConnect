import { z } from 'zod';

export const MAX_CART_ITEM_QUANTITY = 100;

export const cartItemIdParamSchema = z.object({
  itemId: z.string().uuid('Cart item ID must be a valid UUID.'),
});

export const addCartItemSchema = z
  .object({
    product_variant_id: z
      .string()
      .uuid('product_variant_id must be a valid UUID.'),
    quantity: z
      .number()
      .int('Quantity must be a whole number.')
      .min(1, 'Quantity must be at least 1.')
      .max(
        MAX_CART_ITEM_QUANTITY,
        `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY}.`
      ),
  })
  .strict();

export const updateCartItemSchema = z
  .object({
    quantity: z
      .number()
      .int('Quantity must be a whole number.')
      .min(1, 'Quantity must be at least 1.')
      .max(
        MAX_CART_ITEM_QUANTITY,
        `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY}.`
      ),
  })
  .strict();

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
