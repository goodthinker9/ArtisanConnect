import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  AssignDeliveryInput,
  CancelDeliveryInput,
  CompleteDeliveryInput,
  ReopenDeliveryInput,
  RecordDeliveryEventInput,
  assignDeliveryBodySchema,
  cancelDeliveryBodySchema,
  completeDeliveryBodySchema,
  deliveryIdParamSchema,
  reopenDeliveryBodySchema,
  recordDeliveryEventBodySchema,
} from './adminDeliveries.schemas';
import {
  assignAdminDelivery,
  cancelAdminDelivery,
  completeAdminDelivery,
  reopenAdminDelivery,
  recordAdminDeliveryEvent,
} from './adminDeliveries.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const postAdminDeliveryAssign = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const orderId = extractIdParam(req.params.orderId ?? req.params.id);
  deliveryIdParamSchema.parse({ id: orderId });
  const input = assignDeliveryBodySchema.parse(req.body ?? {}) as AssignDeliveryInput;
  const result = await assignAdminDelivery(req.user.id, orderId, input);
  res.status(200).json({ data: result });
});

export const postAdminDeliveryEvent = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const deliveryId = extractIdParam(req.params.id);
  deliveryIdParamSchema.parse({ id: deliveryId });
  const input = recordDeliveryEventBodySchema.parse(req.body ?? {}) as RecordDeliveryEventInput;
  const result = await recordAdminDeliveryEvent(req.user.id, deliveryId, input);
  res.status(200).json({ data: result });
});

export const postAdminDeliveryComplete = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const deliveryId = extractIdParam(req.params.id);
  deliveryIdParamSchema.parse({ id: deliveryId });
  const input = completeDeliveryBodySchema.parse(req.body ?? {}) as CompleteDeliveryInput;
  const result = await completeAdminDelivery(req.user.id, deliveryId, input);
  res.status(200).json({ data: result });
});

export const postAdminDeliveryCancel = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const deliveryId = extractIdParam(req.params.id);
  deliveryIdParamSchema.parse({ id: deliveryId });
  const input = cancelDeliveryBodySchema.parse(req.body ?? {}) as CancelDeliveryInput;
  const result = await cancelAdminDelivery(req.user.id, deliveryId, input);
  res.status(200).json({ data: result });
});

export const postAdminDeliveryReopen = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const deliveryId = extractIdParam(req.params.id);
  deliveryIdParamSchema.parse({ id: deliveryId });
  const input = reopenDeliveryBodySchema.parse(req.body ?? {}) as ReopenDeliveryInput;
  const result = await reopenAdminDelivery(req.user.id, deliveryId, input);
  res.status(200).json({ data: result });
});