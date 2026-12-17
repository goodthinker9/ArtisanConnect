import { z } from 'zod';

export const PROTECTED_CATEGORY_FIELDS = new Set(['id', 'created_at', 'updated_at']);

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyCategoryName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const categoryIdParamSchema = z.object({
  id: z.string().uuid('Category ID must be a valid UUID.'),
});

export const publicCategoriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const adminCategoriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  is_active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const createCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Category name must be at least 2 characters.')
      .max(80, 'Category name cannot exceed 80 characters.'),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, 'Slug must be at least 2 characters.')
      .max(80, 'Slug cannot exceed 80 characters.')
      .regex(slugRegex, 'Slug must use lowercase letters, numbers, and hyphens only.')
      .optional(),
    description: z
      .union([z.string().trim().max(500, 'Description cannot exceed 500 characters.'), z.null()])
      .optional(),
    icon_name: z
      .union([
        z.string().trim().min(1, 'Icon name cannot be empty.').max(60),
        z.null(),
      ])
      .optional(),
    display_order: z.coerce
      .number()
      .int('Display order must be an integer.')
      .min(0, 'Display order cannot be negative.')
      .default(0),
    is_active: z.boolean().default(true),
  })
  .strict();

export const updateCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Category name must be at least 2 characters.')
      .max(80, 'Category name cannot exceed 80 characters.')
      .optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, 'Slug must be at least 2 characters.')
      .max(80, 'Slug cannot exceed 80 characters.')
      .regex(slugRegex, 'Slug must use lowercase letters, numbers, and hyphens only.')
      .optional(),
    description: z
      .union([z.string().trim().max(500, 'Description cannot exceed 500 characters.'), z.null()])
      .optional(),
    icon_name: z
      .union([
        z.string().trim().min(1, 'Icon name cannot be empty.').max(60),
        z.null(),
      ])
      .optional(),
    display_order: z.coerce
      .number()
      .int('Display order must be an integer.')
      .min(0, 'Display order cannot be negative.')
      .optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable category field must be provided.',
  });

export type PublicCategoriesQuery = z.infer<typeof publicCategoriesQuerySchema>;
export type AdminCategoriesQuery = z.infer<typeof adminCategoriesQuerySchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
