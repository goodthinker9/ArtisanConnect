import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../../middleware/validate';
import { PaymentsServiceDeps } from '../payments/payments.service';
import { createAdminPaymentsController } from './adminPayments.controller';
import {
  adminPaymentsQuerySchema,
  paymentIdParamSchema,
  refundPaymentBodySchema,
  reverifyPaymentBodySchema,
} from './adminPayments.schemas';

export function createAdminPaymentsRouter(deps?: PaymentsServiceDeps): Router {
  const router = Router();
  const controller = createAdminPaymentsController(deps);

  router.use(requireAuth, requireRole('admin'));

  router.get(
    '/',
    validateQuery(adminPaymentsQuerySchema),
    controller.getAdminPayments
  );

  router.get(
    '/:id',
    validateParams(paymentIdParamSchema),
    controller.getAdminPayment
  );

  router.post(
    '/:id/verify',
    validateParams(paymentIdParamSchema),
    validateBody(reverifyPaymentBodySchema),
    controller.postReverifyAdminPayment
  );

  router.post(
    '/:id/refund',
    validateParams(paymentIdParamSchema),
    validateBody(refundPaymentBodySchema),
    controller.postRefundAdminPayment
  );

  return router;
}
