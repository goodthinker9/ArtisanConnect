import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  registerDevicePushToken,
  removeDevicePushToken,
} from './devicePushTokens.service';

export const postDevicePushToken = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const token = await registerDevicePushToken(req.user.id, req.body);
    res.status(201).json({ data: { token } });
  }
);

export const deleteDevicePushToken = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const deleted = await removeDevicePushToken(
      req.user.id,
      String(req.params.id)
    );
    res.status(200).json({ data: { deleted: true, id: deleted.id } });
  }
);
