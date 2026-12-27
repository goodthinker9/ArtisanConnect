import { z } from 'zod';

const expoPushTokenSchema = z
  .string()
  .trim()
  .min(1, 'Expo push token is required.')
  .max(512, 'Expo push token cannot exceed 512 characters.')
  .regex(
    /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/,
    'Expo push token format is invalid.'
  );

export const registerDevicePushTokenSchema = z.object({
  expoPushToken: expoPushTokenSchema,
  platform: z.enum(['ios', 'android', 'web']),
  deviceId: z
    .string()
    .trim()
    .min(1, 'Device ID cannot be empty.')
    .max(255, 'Device ID cannot exceed 255 characters.')
    .optional(),
  appVersion: z
    .string()
    .trim()
    .min(1, 'App version cannot be empty.')
    .max(64, 'App version cannot exceed 64 characters.')
    .optional(),
});

export const devicePushTokenIdParamSchema = z.object({
  id: z.string().uuid('Device push token ID must be a valid UUID.'),
});

export type RegisterDevicePushTokenInput = z.infer<
  typeof registerDevicePushTokenSchema
>;
