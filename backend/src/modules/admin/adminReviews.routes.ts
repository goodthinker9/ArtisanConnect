import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { createAdminReviewsController } from './adminReviews.controller';
import {
  adminReviewIdParamSchema,
  listAdminReviewsQuerySchema,
  updateAdminReviewVisibilitySchema,
} from './adminReviews.schemas';
import { AdminReviewsServiceDeps } from './adminReviews.service';

export function createAdminReviewsRouter(deps?: AdminReviewsServiceDeps): Router {
  const router = Router();
  const controller = createAdminReviewsController(deps);

  router.use(requireAuth, requireRole('admin'));

  router.get(
    '/',
    validateQuery(listAdminReviewsQuerySchema),
    controller.getAdminReviews
  );

  router.patch(
    '/:reviewId/visibility',
    validateParams(adminReviewIdParamSchema),
    validateBody(updateAdminReviewVisibilitySchema),
    controller.patchAdminReviewVisibility
  );

  return router;
}

export const adminReviewsRouter = createAdminReviewsRouter();
