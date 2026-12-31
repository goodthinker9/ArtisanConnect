import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { createReviewsController } from './reviews.controller';
import {
  createReviewSchema,
  listProductReviewsQuerySchema,
  productIdParamSchema,
  reviewIdParamSchema,
  updateReviewSchema,
} from './reviews.schemas';
import { ReviewsServiceDeps } from './reviews.service';

export function createPublicProductReviewsRouter(deps?: ReviewsServiceDeps): Router {
  const router = Router();
  const controller = createReviewsController(deps);

  router.get(
    '/:productId/reviews',
    validateParams(productIdParamSchema),
    validateQuery(listProductReviewsQuerySchema),
    controller.getProductReviews
  );

  return router;
}

export function createReviewsRouter(deps?: ReviewsServiceDeps): Router {
  const router = Router();
  const controller = createReviewsController(deps);

  router.use(requireAuth, requireRole('customer'));

  router.post('/', validateBody(createReviewSchema), controller.postReview);
  router.patch(
    '/:reviewId',
    validateParams(reviewIdParamSchema),
    validateBody(updateReviewSchema),
    controller.patchReview
  );
  router.delete(
    '/:reviewId',
    validateParams(reviewIdParamSchema),
    controller.deleteReview
  );

  return router;
}

export const publicProductReviewsRouter = createPublicProductReviewsRouter();
export const reviewsRouter = createReviewsRouter();
