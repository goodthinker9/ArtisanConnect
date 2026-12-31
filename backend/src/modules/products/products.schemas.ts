import { z } from 'zod';

const optionalNonEmptyNumber = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return value;
}, z.coerce.number().finite('Price filter must be a finite number.').min(0, 'Price filter cannot be negative.').max(100000000, 'Price filter exceeds the maximum allowed value.').optional());

export const PUBLIC_PRODUCT_SORTS = ['newest', 'price_asc', 'price_desc', 'newest_images_first'] as const;
export type PublicProductSort = (typeof PUBLIC_PRODUCT_SORTS)[number];

export const publicProductIdParamSchema = z.object({
  id: z.string().uuid('Product ID must be a valid UUID.'),
});

export const listPublicProductsQuerySchema = z
  .object({
    page: z.coerce.number().int('Page must be an integer.').min(1, 'Page must be at least 1.').default(1),
    limit: z.coerce
      .number()
      .int('Limit must be an integer.')
      .min(1, 'Limit must be at least 1.')
      .max(50, 'Limit cannot exceed 50.')
      .default(20),
    search: z
      .string()
      .trim()
      .max(100, 'Search query cannot exceed 100 characters.')
      .transform((val) => (val.length === 0 ? undefined : val))
      .optional(),
    category_id: z.string().uuid('category_id must be a valid UUID.').optional(),
    artisan_profile_id: z.string().uuid('artisan_profile_id must be a valid UUID.').optional(),
    min_price: optionalNonEmptyNumber,
    max_price: optionalNonEmptyNumber,
    sort: z.enum(PUBLIC_PRODUCT_SORTS).default('newest'),
  })
  .refine(
    (data) =>
      data.min_price === undefined ||
      data.max_price === undefined ||
      data.min_price <= data.max_price,
    {
      message: 'min_price cannot be greater than max_price.',
      path: ['min_price'],
    }
  );

export type ListPublicProductsQuery = z.infer<typeof listPublicProductsQuerySchema>;
