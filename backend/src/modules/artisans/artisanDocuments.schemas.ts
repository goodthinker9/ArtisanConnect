import { z } from 'zod';

export const ARTISAN_DOCUMENT_TYPES = [
  'national_id',
  'business_license',
  'craft_certificate',
  'workshop_photo',
  'other',
] as const;

export const artisanDocumentTypeSchema = z.enum(ARTISAN_DOCUMENT_TYPES);

export const uploadDocumentMetadataSchema = z
  .object({
    document_type: artisanDocumentTypeSchema,
    notes: z.string().trim().max(500, 'Notes cannot exceed 500 characters.').optional(),
  })
  .strict();

export const documentIdParamSchema = z.object({
  id: z.string().uuid('Document ID must be a valid UUID.'),
});

export const listDocumentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type UploadDocumentMetadataInput = z.infer<typeof uploadDocumentMetadataSchema>;
export type ListDocumentsQueryInput = z.infer<typeof listDocumentsQuerySchema>;