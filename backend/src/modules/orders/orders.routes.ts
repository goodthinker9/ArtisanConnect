import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import {
  getMyOrder,
  getMyOrders,
  postCancelMyOrder,
  postOrder,
} from './orders.controller';
import {
  cancelCustomerOrderSchema,
  createCustomerOrderSchema,
  customerOrdersQuerySchema,
  orderIdParamSchema,
} from './orders.schemas';

export const ordersRouter = Router();

ordersRouter.use(requireAuth, requireRole('customer'));

ordersRouter.post('/', validateBody(createCustomerOrderSchema), postOrder);
ordersRouter.get('/', validateQuery(customerOrdersQuerySchema), getMyOrders);
ordersRouter.get('/:id', validateParams(orderIdParamSchema), getMyOrder);
ordersRouter.post(
  '/:id/cancel',
  validateParams(orderIdParamSchema),
  validateBody(cancelCustomerOrderSchema),
  postCancelMyOrder
);
