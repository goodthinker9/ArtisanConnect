import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import {
  approveAdminProductHandler,
  getAdminProductById,
  getAdminProducts,
  rejectAdminProductHandler,
} from './productModeration.controller';
import {
  adminProductsQuerySchema,
  approveProductSchema,
  productIdParamSchema,
  rejectProductSchema,
} from './productModeration.schemas';

export const productModerationRouter = Router();

productModerationRouter.use(requireAuth, requireRole('admin'));

productModerationRouter.get(
  '/',
  validateQuery(adminProductsQuerySchema),
  getAdminProducts
);

productModerationRouter.get(
  '/:id',
  validateParams(productIdParamSchema),
  getAdminProductById
);

productModerationRouter.post(
  '/:id/approve',
  validateParams(productIdParamSchema),
  validateBody(approveProductSchema),
  approveAdminProductHandler
);

productModerationRouter.post(
  '/:id/reject',
  validateParams(productIdParamSchema),
  validateBody(rejectProductSchema),
  rejectAdminProductHandler
);