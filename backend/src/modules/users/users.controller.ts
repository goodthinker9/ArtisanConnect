import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import { UpdateProfileInput } from './users.schemas';
import { getUserProfile, updateUserProfile } from './users.service';

export const getMyProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const user = await getUserProfile(req.user.id);
  res.status(200).json({ data: { user } });
});

export const patchMyProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const updated = await updateUserProfile(req.user.id, req.body as UpdateProfileInput);
  res.status(200).json({ data: { user: updated } });
});
