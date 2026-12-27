import { Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import {
  getNotifications,
  getNotificationsUnreadCount,
  patchNotificationRead,
  patchNotificationsReadAll,
} from './notifications.controller';
import {
  deleteDevicePushToken,
  postDevicePushToken,
} from './devicePushTokens.controller';
import {
  devicePushTokenIdParamSchema,
  registerDevicePushTokenSchema,
} from './devicePushTokens.schemas';
import { notificationIdParamSchema } from './notifications.schemas';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get('/', getNotifications);
notificationsRouter.get('/unread-count', getNotificationsUnreadCount);
notificationsRouter.patch(
  '/:id/read',
  validateParams(notificationIdParamSchema),
  patchNotificationRead
);
notificationsRouter.patch('/read-all', patchNotificationsReadAll);

notificationsRouter.post(
  '/device-tokens',
  validateBody(registerDevicePushTokenSchema),
  postDevicePushToken
);
notificationsRouter.delete(
  '/device-tokens/:id',
  validateParams(devicePushTokenIdParamSchema),
  deleteDevicePushToken
);
