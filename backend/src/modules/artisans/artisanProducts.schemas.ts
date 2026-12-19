import { z } from 'zod';

export const PROTECTED_PRODUCT_FIELDS = new Set([
  'id',
  'artisan_profile_id',
  'status',
  'rejection_reason',
  'published_at',
  'created_at',
  'updated_at',
]);

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyProductName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const productIdParamSchema = z.object({
  id: z.string().uuid('Product ID must be a valid UUID.'),
});

export const listArtisanProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const createProductSchema = z
  .object({
    category_id: z.string().uuid('Category ID must be a valid UUID.'),
    name: z
      .string()
      .trim()
      .min(2, 'Product name must be at least 2 characters.')
      .max(160, 'Product name cannot exceed 160 characters.'),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, 'Slug must be at least 2 characters.')
      .max(160, 'Slug cannot exceed 160 characters.')
      .regex(slugRegex, 'Slug must use lowercase letters, numbers, and single hyphens only.')
      .optional(),
    description: z
      .string()
      .trim()
      .min(1, 'Product description is required.')
      .max(4000, 'Product description cannot exceed 4000 characters.'),
    base_price_etb: z.coerce
      .number()
      .finite('Price must be a finite number.')
      .min(0, 'Price cannot be negative.')
      .max(100000000, 'Price exceeds the maximum allowed value.'),
    materials: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
    craftsmanship: z
      .union([z.string().trim().min(1).max(1000), z.null()])
      .optional()
      .default(null),
    origin_region: z
      .string()
      .trim()
      .min(2, 'Origin region must be at least 2 characters.')
      .max(80, 'Origin region cannot exceed 80 characters.'),
    specifications: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
    is_handmade: z.boolean().optional().default(true),
  })
  .strict();

export const updateProductSchema = z
  .object({
    category_id: z.string().uuid('Category ID must be a valid UUID.').optional(),
    name: z
      .string()
      .trim()
      .min(2, 'Product name must be at least 2 characters.')
      .max(160, 'Product name cannot exceed 160 characters.')
      .optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, 'Slug must be at least 2 characters.')
      .max(160, 'Slug cannot exceed 160 characters.')
      .regex(slugRegex, 'Slug must use lowercase letters, numbers, and single hyphens only.')
      .optional(),
    description: z
      .string()
      .trim()
      .min(1, 'Product description is required.')
      .max(4000, 'Product description cannot exceed 4000 characters.')
      .optional(),
    base_price_etb: z.coerce
      .number()
      .finite('Price must be a finite number.')
      .min(0, 'Price cannot be negative.')
      .max(100000000, 'Price exceeds the maximum allowed value.')
      .optional(),
    materials: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
    craftsmanship: z.union([z.string().trim().min(1).max(1000), z.null()]).optional(),
    origin_region: z
      .string()
      .trim()
      .min(2, 'Origin region must be at least 2 characters.')
      .max(80, 'Origin region cannot exceed 80 characters.')
      .optional(),
    specifications: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
    is_handmade: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one product field must be provided for update.',
  });

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListArtisanProductsQueryInput = z.infer<typeof listArtisanProductsQuerySchema>;