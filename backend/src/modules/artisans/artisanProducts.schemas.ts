import { z } from 'zod';

export const MAX_STOCK_QUANTITY = 1000000;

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

export const productImageIdParamSchema = z.object({
  id: z.string().uuid('Product ID must be a valid UUID.'),
  imageId: z.string().uuid('Image ID must be a valid UUID.'),
});

export const uploadProductImageMetadataSchema = z
  .object({
    alt_text: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z
        .string()
        .trim()
        .min(1, 'Image alt text cannot be empty.')
        .max(200, 'Image alt text cannot exceed 200 characters.')
        .optional()
    ),
    is_primary: z.preprocess(
      (value) => {
        if (value === undefined || value === null || value === '') return undefined;
        if (value === 'true') return true;
        if (value === 'false') return false;
        return value;
      },
      z.boolean().optional()
    ),
  })
  .strict();

export const listArtisanProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const stockQuantitySchema = z
  .number({
    error: 'Stock quantity must be a whole number between 0 and 1,000,000.',
  })
  .finite('Stock quantity must be a valid number.')
  .int('Stock quantity must be a whole number.')
  .min(0, 'Stock quantity cannot be negative.')
  .max(MAX_STOCK_QUANTITY, 'Stock quantity cannot exceed 1,000,000.');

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
    stock_quantity: stockQuantitySchema.optional().default(0),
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
    stock_quantity: stockQuantitySchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one product field must be provided for update.',
  });

export const updateProductStockSchema = z
  .object({
    stock_quantity: stockQuantitySchema,
  })
  .strict();

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type UpdateProductStockInput = z.infer<typeof updateProductStockSchema>;
export type ListArtisanProductsQueryInput = z.infer<typeof listArtisanProductsQuerySchema>;
export type UploadProductImageMetadataInput = z.infer<
  typeof uploadProductImageMetadataSchema
>;