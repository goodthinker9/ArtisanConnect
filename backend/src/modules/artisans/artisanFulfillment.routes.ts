import { Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { requireRole } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import {
  artisanFulfillmentActionSchema,
  artisanOrderIdParamSchema,
  artisanOrderItemParamsSchema,
  artisanOrdersQuerySchema,
  rejectFulfillmentSchema,
} from './artisanFulfillment.schemas';
import {
  acceptArtisanFulfillmentHandler,
  getArtisanOrderHandler,
  listArtisanOrdersHandler,
  markReadyArtisanFulfillmentHandler,
  prepareArtisanFulfillmentHandler,
  rejectArtisanFulfillmentHandler,
} from './artisanFulfillment.controller';

export const artisanFulfillmentRouter = Router();

artisanFulfillmentRouter.use(requireAuth, requireRole('artisan'));

artisanFulfillmentRouter.get(
  '/',
  validateQuery(artisanOrdersQuerySchema),
  listArtisanOrdersHandler
);

artisanFulfillmentRouter.get(
  '/:orderId',
  validateParams(artisanOrderIdParamSchema),
  getArtisanOrderHandler
);

artisanFulfillmentRouter.post(
  '/:orderId/items/:orderItemId/accept',
  validateParams(artisanOrderItemParamsSchema),
  validateBody(artisanFulfillmentActionSchema),
  acceptArtisanFulfillmentHandler
);

artisanFulfillmentRouter.post(
  '/:orderId/items/:orderItemId/reject',
  validateParams(artisanOrderItemParamsSchema),
  validateBody(rejectFulfillmentSchema),
  rejectArtisanFulfillmentHandler
);

artisanFulfillmentRouter.post(
  '/:orderId/items/:orderItemId/preparing',
  validateParams(artisanOrderItemParamsSchema),
  validateBody(artisanFulfillmentActionSchema),
  prepareArtisanFulfillmentHandler
);

artisanFulfillmentRouter.post(
  '/:orderId/items/:orderItemId/ready-for-shipment',
  validateParams(artisanOrderItemParamsSchema),
  validateBody(artisanFulfillmentActionSchema),
  markReadyArtisanFulfillmentHandler
);