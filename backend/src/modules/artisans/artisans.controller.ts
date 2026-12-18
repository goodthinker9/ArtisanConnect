import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  CreateArtisanProfileInput,
  UpdateArtisanProfileInput,
} from './artisans.schemas';
import {
  createArtisanProfile,
  getArtisanProfile,
  updateArtisanProfile,
} from './artisans.service';

export const getMyArtisanProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const profile = await getArtisanProfile(req.user.id);
  res.status(200).json({ data: { artisan_profile: profile } });
});

export const postMyArtisanProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const profile = await createArtisanProfile(
    req.user.id,
    req.body as CreateArtisanProfileInput
  );
  res.status(201).json({ data: { artisan_profile: profile } });
});

export const patchMyArtisanProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const profile = await updateArtisanProfile(
    req.user.id,
    req.body as UpdateArtisanProfileInput
  );
  res.status(200).json({ data: { artisan_profile: profile } });
});