import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  CreateReviewInput,
  listProductReviewsQuerySchema,
  UpdateReviewInput,
} from './reviews.schemas';
import {
  createCustomerReview,
  deleteCustomerReview,
  listPublicProductReviews,
  ReviewsServiceDeps,
  updateCustomerReview,
} from './reviews.service';

export function createReviewsController(deps?: ReviewsServiceDeps) {
  const getProductReviews = asyncHandler(async (req: Request, res: Response) => {
    const productId = String(req.params.productId);
    const query = listProductReviewsQuerySchema.parse(req.query);
    const result = await listPublicProductReviews(productId, query, deps);
    res.status(200).json({ data: result });
  });

  const postReview = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const body = req.body as CreateReviewInput;
    const review = await createCustomerReview(req.user.id, body, deps);
    res.status(201).json({ data: { review } });
  });

  const patchReview = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const reviewId = String(req.params.reviewId);
    const body = req.body as UpdateReviewInput;
    const review = await updateCustomerReview(req.user.id, reviewId, body, deps);
    res.status(200).json({ data: { review } });
  });

  const deleteReview = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const reviewId = String(req.params.reviewId);
    const result = await deleteCustomerReview(req.user.id, reviewId, deps);
    res.status(200).json({ data: result });
  });

  return {
    getProductReviews,
    postReview,
    patchReview,
    deleteReview,
  };
}
