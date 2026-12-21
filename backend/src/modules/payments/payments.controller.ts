import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  InitiatePaymentInput,
  initiatePaymentSchema,
  txRefParamSchema,
} from './payments.schemas';
import {
  handleChapaWebhook,
  initiateCustomerOrderPayment,
  PaymentsServiceDeps,
  verifyCustomerPayment,
} from './payments.service';

function extractStringParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export function createPaymentsController(deps?: PaymentsServiceDeps) {
  const postInitiatePayment = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const input = initiatePaymentSchema.parse(req.body) as InitiatePaymentInput;
    const result = await initiateCustomerOrderPayment(req.user.id, input, deps);
    res.status(result.is_replay ? 200 : 201).json({ data: result });
  });

  const postVerifyPayment = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const { txRef } = txRefParamSchema.parse({
      txRef: extractStringParam(req.params.txRef),
    });
    const result = await verifyCustomerPayment(req.user.id, txRef, deps);
    res.status(200).json({ data: result });
  });

  const postChapaWebhook = asyncHandler(async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const rawXChapa = req.headers['x-chapa-signature'];
    const rawChapa = req.headers['chapa-signature'];
    const xChapaSignature = typeof rawXChapa === 'string' ? rawXChapa : undefined;
    const chapaSignature = typeof rawChapa === 'string' ? rawChapa : undefined;
    const result = await handleChapaWebhook(
      rawBody,
      { xChapaSignature, chapaSignature },
      deps
    );
    res.status(200).json({ data: result });
  });

  return {
    postInitiatePayment,
    postVerifyPayment,
    postChapaWebhook,
  };
}
