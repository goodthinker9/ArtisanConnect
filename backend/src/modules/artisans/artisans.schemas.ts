import { z } from 'zod';

export const PROTECTED_ARTISAN_FIELDS = new Set([
  'id',
  'user_id',
  'verification_status',
  'verified_at',
  'verified_by',
  'profile_image_bucket',
  'created_at',
  'updated_at',
]);

const nullableText = (max: number) =>
  z.union([z.string().trim().min(1, 'Text cannot be empty.').max(max), z.null()]).optional();

const slugSchema = z
  .string()
  .trim()
  .min(2, 'Slug must be at least 2 characters.')
  .max(120, 'Slug cannot exceed 120 characters.')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Slug must use lowercase letters, numbers, and single hyphens without leading or trailing hyphens.'
  );

const artisanProfileImageMetadataSchema = z
  .object({
    width: z
      .number()
      .int('Width must be an integer.')
      .positive('Width must be a positive number.')
      .max(100000, 'Width exceeds the maximum allowed value.')
      .optional(),
    height: z
      .number()
      .int('Height must be an integer.')
      .positive('Height must be a positive number.')
      .max(100000, 'Height exceeds the maximum allowed value.')
      .optional(),
  })
  .strict();

export const createArtisanProfileSchema = z
  .object({
    business_name: z
      .string()
      .trim()
      .min(2, 'Business name must be at least 2 characters.')
      .max(120, 'Business name cannot exceed 120 characters.'),
    slug: slugSchema,
    craft_specialty: z
      .string()
      .trim()
      .min(2, 'Craft specialty must be at least 2 characters.')
      .max(120, 'Craft specialty cannot exceed 120 characters.'),
    bio: nullableText(2000),
    region: z
      .string()
      .trim()
      .min(2, 'Region must be at least 2 characters.')
      .max(80, 'Region cannot exceed 80 characters.'),
    city: z
      .string()
      .trim()
      .min(2, 'City must be at least 2 characters.')
      .max(80, 'City cannot exceed 80 characters.'),
    profile_image_path: z
      .union([
        z.string().trim().min(1).max(500),
        z.null(),
      ])
      .optional(),
    profile_image_metadata: artisanProfileImageMetadataSchema.optional().default({}),
    is_accepting_orders: z.boolean().optional().default(true),
  })
  .strict();

export const updateArtisanProfileSchema = z
  .object({
    business_name: z
      .string()
      .trim()
      .min(2, 'Business name must be at least 2 characters.')
      .max(120, 'Business name cannot exceed 120 characters.')
      .optional(),
    slug: slugSchema.optional(),
    craft_specialty: z
      .string()
      .trim()
      .min(2, 'Craft specialty must be at least 2 characters.')
      .max(120, 'Craft specialty cannot exceed 120 characters.')
      .optional(),
    bio: z.union([z.string().trim().min(1, 'Bio cannot be empty.').max(2000), z.null()]).optional(),
    region: z
      .string()
      .trim()
      .min(2, 'Region must be at least 2 characters.')
      .max(80, 'Region cannot exceed 80 characters.')
      .optional(),
    city: z
      .string()
      .trim()
      .min(2, 'City must be at least 2 characters.')
      .max(80, 'City cannot exceed 80 characters.')
      .optional(),
    profile_image_path: z
      .union([z.string().trim().min(1).max(500), z.null()])
      .optional(),
    profile_image_metadata: artisanProfileImageMetadataSchema.optional(),
    is_accepting_orders: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one artisan profile field must be provided for update.',
  });

export type CreateArtisanProfileInput = z.infer<typeof createArtisanProfileSchema>;
export type UpdateArtisanProfileInput = z.infer<typeof updateArtisanProfileSchema>;

export const listArtisanReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const publicArtisanIdParamSchema = z.strictObject({
  id: z.string().uuid('Artisan ID must be a valid UUID.'),
});

export const listPublicArtisansQuerySchema = z.object({
  page: z.coerce.number().int('Page must be an integer.').min(1, 'Page must be at least 1.').default(1),
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(50, 'Limit cannot exceed 50.')
    .default(20),
});

export type ListPublicArtisansQuery = z.infer<typeof listPublicArtisansQuerySchema>;

export type ListArtisanReviewsQueryInput = z.infer<typeof listArtisanReviewsQuerySchema>;