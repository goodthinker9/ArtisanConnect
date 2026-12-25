import { Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateParams } from '../../middleware/validate';
import {
  getNotifications,
  getNotificationsUnreadCount,
  patchNotificationRead,
  patchNotificationsReadAll,
} from './notifications.controller';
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