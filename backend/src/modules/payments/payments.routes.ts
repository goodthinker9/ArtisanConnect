import express, { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import { createPaymentsController } from './payments.controller';
import { initiatePaymentSchema, txRefParamSchema } from './payments.schemas';
import { PaymentsServiceDeps } from './payments.service';

export function createPaymentsRouter(deps?: PaymentsServiceDeps): Router {
  const router = Router();
  const controller = createPaymentsController(deps);

  router.use(requireAuth, requireRole('customer'));

  router.post(
    '/initiate',
    validateBody(initiatePaymentSchema),
    controller.postInitiatePayment
  );
  router.post(
    '/:txRef/verify',
    validateParams(txRefParamSchema),
    controller.postVerifyPayment
  );

  return router;
}

export function createWebhooksRouter(deps?: PaymentsServiceDeps): Router {
  const router = Router();
  const controller = createPaymentsController(deps);

  // Use raw byte buffering BEFORE global express.json() so HMAC-SHA256
  // compares the exact transmitted wire bytes.
  router.post(
    '/chapa',
    express.raw({ type: '*/*', limit: '64kb' }),
    controller.postChapaWebhook
  );

  return router;
}
