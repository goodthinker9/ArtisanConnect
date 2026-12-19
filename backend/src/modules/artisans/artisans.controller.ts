import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  CreateArtisanProfileInput,
  UpdateArtisanProfileInput,
  listArtisanReviewsQuerySchema,
} from './artisans.schemas';
import {
  createArtisanProfile,
  getArtisanProfile,
  getMyArtisanReviews,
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

export const getMyArtisanReviewsHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const parsedQuery = listArtisanReviewsQuerySchema.parse(req.query);
  const result = await getMyArtisanReviews(
    req.user.id,
    parsedQuery.page,
    parsedQuery.limit
  );
  res.status(200).json({ data: { reviews: result.reviews, pagination: result.pagination } });
});