import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateParams, validateQuery } from '../../middleware/validate';
import { getAdminOrder, getAdminOrders } from './adminOrders.controller';
import { adminOrdersQuerySchema, orderIdParamSchema } from './adminOrders.schemas';

export const adminOrdersRouter = Router();

adminOrdersRouter.use(requireAuth, requireRole('admin'));

adminOrdersRouter.get(
  '/',
  validateQuery(adminOrdersQuerySchema),
  getAdminOrders
);

adminOrdersRouter.get(
  '/:id',
  validateParams(orderIdParamSchema),
  getAdminOrder
);
