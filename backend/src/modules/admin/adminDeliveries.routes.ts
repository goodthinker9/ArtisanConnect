import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import {
  postAdminDeliveryCancel,
  postAdminDeliveryComplete,
  postAdminDeliveryEvent,
  postAdminDeliveryReopen,
} from './adminDeliveries.controller';
import {
  cancelDeliveryBodySchema,
  completeDeliveryBodySchema,
  deliveryIdParamSchema,
  reopenDeliveryBodySchema,
  recordDeliveryEventBodySchema,
} from './adminDeliveries.schemas';

export const adminDeliveriesRouter = Router();

adminDeliveriesRouter.use(requireAuth, requireRole('admin'));

adminDeliveriesRouter.post(
  '/:id/events',
  validateParams(deliveryIdParamSchema),
  validateBody(recordDeliveryEventBodySchema),
  postAdminDeliveryEvent
);

adminDeliveriesRouter.post(
  '/:id/complete',
  validateParams(deliveryIdParamSchema),
  validateBody(completeDeliveryBodySchema),
  postAdminDeliveryComplete
);

adminDeliveriesRouter.post(
  '/:id/cancel',
  validateParams(deliveryIdParamSchema),
  validateBody(cancelDeliveryBodySchema),
  postAdminDeliveryCancel
);

adminDeliveriesRouter.post(
  '/:id/reopen',
  validateParams(deliveryIdParamSchema),
  validateBody(reopenDeliveryBodySchema),
  postAdminDeliveryReopen
);