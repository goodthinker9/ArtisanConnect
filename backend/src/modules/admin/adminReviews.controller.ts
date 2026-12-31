import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  listAdminReviewsQuerySchema,
  UpdateAdminReviewVisibilityInput,
} from './adminReviews.schemas';
import {
  AdminReviewsServiceDeps,
  listAdminReviews,
  updateAdminReviewVisibility,
} from './adminReviews.service';

export function createAdminReviewsController(deps?: AdminReviewsServiceDeps) {
  const getAdminReviews = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const query = listAdminReviewsQuerySchema.parse(req.query);
    const result = await listAdminReviews(req.user.id, query, deps);
    res.status(200).json({ data: result });
  });

  const patchAdminReviewVisibility = asyncHandler(
    async (req: Request, res: Response) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
      }
      const reviewId = String(req.params.reviewId);
      const body = req.body as UpdateAdminReviewVisibilityInput;
      const review = await updateAdminReviewVisibility(
        req.user.id,
        reviewId,
        body.is_visible,
        deps
      );
      res.status(200).json({ data: { review } });
    }
  );

  return {
    getAdminReviews,
    patchAdminReviewVisibility,
  };
}
