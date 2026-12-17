import { z } from 'zod';

export const PROTECTED_USER_FIELDS = new Set([
  'id',
  'email',
  'role',
  'account_status',
  'created_at',
  'updated_at',
]);

const phoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+?[0-9\s()-]{9,20}$/,
    'Phone number must contain 9–20 digits or valid phone characters.'
  );

export const updateProfileSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(120, 'Full name cannot exceed 120 characters.')
      .optional(),
    phone_number: z.union([phoneSchema, z.null()]).optional(),
    avatar_path: z
      .union([
        z
          .string()
          .trim()
          .min(1, 'Avatar path cannot be empty.')
          .max(500, 'Avatar path is too long.'),
        z.null(),
      ])
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.full_name !== undefined ||
      data.phone_number !== undefined ||
      data.avatar_path !== undefined,
    { message: 'At least one updatable profile field must be provided.' }
  );

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
