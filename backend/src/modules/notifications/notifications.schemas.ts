import { z } from 'zod';

export const notificationIdParamSchema = z.object({
  id: z.string().uuid('Notification ID must be a valid UUID.'),
});

export const notificationsQuerySchema = z.object({
  page: z.coerce
    .number()
    .int('Page must be an integer.')
    .min(1, 'Page must be at least 1.')
    .default(1),
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(100, 'Limit cannot exceed 100.')
    .default(20),
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === 'true')),
});

export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;