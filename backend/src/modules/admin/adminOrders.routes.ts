import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import {
  getAdminOrder,
  getAdminOrders,
  postAdminOrderCancel,
  postAdminOrderStatus,
} from './adminOrders.controller';
import { postAdminDeliveryAssign } from './adminDeliveries.controller';
import {
  adminOrdersQuerySchema,
  cancelOrderSchema,
  orderIdParamSchema,
  transitionOrderStatusSchema,
} from './adminOrders.schemas';
import { assignDeliveryBodySchema, orderIdParamSchema as deliveryOrderIdParamSchema } from './adminDeliveries.schemas';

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

adminOrdersRouter.post(
  '/:id/status',
  validateParams(orderIdParamSchema),
  validateBody(transitionOrderStatusSchema),
  postAdminOrderStatus
);

adminOrdersRouter.post(
  '/:id/cancel',
  validateParams(orderIdParamSchema),
  validateBody(cancelOrderSchema),
  postAdminOrderCancel
);

adminOrdersRouter.post(
  '/:orderId/delivery/assign',
  validateParams(deliveryOrderIdParamSchema),
  validateBody(assignDeliveryBodySchema),
  postAdminDeliveryAssign
);
