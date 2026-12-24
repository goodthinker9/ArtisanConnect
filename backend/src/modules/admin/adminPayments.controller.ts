import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import { PaymentsServiceDeps } from '../payments/payments.service';
import {
  AdminPaymentsQuery,
  adminPaymentsQuerySchema,
  paymentIdParamSchema,
  refundPaymentBodySchema,
  reverifyPaymentBodySchema,
} from './adminPayments.schemas';
import {
  adminRecordPaymentRefund,
  adminReverifyPayment,
  getAdminPaymentById,
  listAdminPayments,
} from './adminPayments.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export function createAdminPaymentsController(deps?: PaymentsServiceDeps) {
  const getAdminPayments = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const query = adminPaymentsQuerySchema.parse(req.query) as AdminPaymentsQuery;
    const result = await listAdminPayments(req.user.id, query);
    res.status(200).json({ data: result });
  });

  const getAdminPayment = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const paymentId = extractIdParam(req.params.id);
    paymentIdParamSchema.parse({ id: paymentId });
    const payment = await getAdminPaymentById(req.user.id, paymentId);
    res.status(200).json({ data: { payment } });
  });

  const postReverifyAdminPayment = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const paymentId = extractIdParam(req.params.id);
    paymentIdParamSchema.parse({ id: paymentId });
    reverifyPaymentBodySchema.parse(req.body);

    const result = await adminReverifyPayment(req.user.id, paymentId, deps);
    res.status(200).json({ data: result });
  });

  const postRefundAdminPayment = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const paymentId = extractIdParam(req.params.id);
    paymentIdParamSchema.parse({ id: paymentId });
    const body = refundPaymentBodySchema.parse(req.body);

    const result = await adminRecordPaymentRefund(req.user.id, paymentId, body);
    res.status(200).json({ data: result });
  });

  return {
    getAdminPayments,
    getAdminPayment,
    postReverifyAdminPayment,
    postRefundAdminPayment,
  };
}
