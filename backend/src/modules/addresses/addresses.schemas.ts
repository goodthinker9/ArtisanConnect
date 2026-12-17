import { z } from 'zod';

const phoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+?[0-9\s()-]{9,20}$/,
    'Phone number must contain 9–20 digits or valid phone characters.'
  );

export const addressIdParamSchema = z.object({
  id: z.string().uuid('Address ID must be a valid UUID.'),
});

export const createAddressSchema = z
  .object({
    label: z
      .union([z.string().trim().min(1).max(60), z.null()])
      .optional(),
    recipient_name: z
      .string()
      .trim()
      .min(2, 'Recipient name must be at least 2 characters.')
      .max(120, 'Recipient name cannot exceed 120 characters.'),
    phone_number: phoneSchema,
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
    street_address: z
      .string()
      .trim()
      .min(5, 'Detailed delivery address must be at least 5 characters.')
      .max(250, 'Detailed delivery address cannot exceed 250 characters.'),
    delivery_instructions: z
      .union([z.string().trim().max(300), z.null()])
      .optional(),
    is_default: z.boolean().optional().default(false),
  })
  .strict();

export const updateAddressSchema = z
  .object({
    label: z
      .union([z.string().trim().min(1).max(60), z.null()])
      .optional(),
    recipient_name: z
      .string()
      .trim()
      .min(2, 'Recipient name must be at least 2 characters.')
      .max(120, 'Recipient name cannot exceed 120 characters.')
      .optional(),
    phone_number: phoneSchema.optional(),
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
    street_address: z
      .string()
      .trim()
      .min(5, 'Detailed delivery address must be at least 5 characters.')
      .max(250, 'Detailed delivery address cannot exceed 250 characters.')
      .optional(),
    delivery_instructions: z
      .union([z.string().trim().max(300), z.null()])
      .optional(),
    is_default: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one address field must be provided for update.',
  });

export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
