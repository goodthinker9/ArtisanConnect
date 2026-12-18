import { z } from 'zod';

export const profileIdParamSchema = z.object({
  profileId: z.string().uuid('profileId must be a valid UUID.'),
});

export const verificationStatusFilterSchema = z.enum([
  'not_submitted',
  'pending',
  'approved',
  'rejected',
  'suspended',
]);

export const listVerificationsQuerySchema = z.object({
  verification_status: verificationStatusFilterSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
});

export const reviewNotesSchema = z.object({
  review_notes: z
    .string()
    .trim()
    .min(1, 'review_notes is required.')
    .max(2000, 'review_notes must be at most 2000 characters.'),
}).strict();

export const rejectVerificationSchema = reviewNotesSchema.extend({
  rejection_reasons: z
    .array(z.string().trim().min(1).max(256))
    .max(20)
    .default([]),
}).strict();

export const approveVerificationSchema = reviewNotesSchema;
export const suspendVerificationSchema = reviewNotesSchema;
export const reopenVerificationSchema = reviewNotesSchema;

export type ListVerificationsQuery = z.infer<typeof listVerificationsQuerySchema>;
export type RejectVerificationInput = z.infer<typeof rejectVerificationSchema>;
export type ReviewNotesInput = z.infer<typeof reviewNotesSchema>;