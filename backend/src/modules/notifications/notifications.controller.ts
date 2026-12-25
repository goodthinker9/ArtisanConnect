import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  notificationsQuerySchema,
  NotificationsQuery,
} from './notifications.schemas';
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.service';

export const getNotifications = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const query = notificationsQuerySchema.parse(req.query) as NotificationsQuery;
  const result = await listNotifications(req.user.id, query);
  res.status(200).json({ data: result });
});

export const getNotificationsUnreadCount = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const unreadCount = await getUnreadCount(req.user.id);
    res.status(200).json({ data: { unread_count: unreadCount } });
  }
);

export const patchNotificationRead = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const notificationId = String(req.params.id);
    const notification = await markNotificationRead(req.user.id, notificationId);
    res.status(200).json({ data: { notification } });
  }
);

export const patchNotificationsReadAll = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const updatedCount = await markAllNotificationsRead(req.user.id);
    res.status(200).json({ data: { updated_count: updatedCount } });
  }
);