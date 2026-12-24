import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  AdminOrdersQuery,
  CancelOrderInput,
  TransitionOrderStatusInput,
  adminOrdersQuerySchema,
  cancelOrderSchema,
  orderIdParamSchema,
  transitionOrderStatusSchema,
} from './adminOrders.schemas';
import {
  cancelAdminOrder,
  getAdminOrderById,
  listAdminOrders,
  transitionAdminOrderStatus,
} from './adminOrders.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getAdminOrders = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const query = adminOrdersQuerySchema.parse(req.query) as AdminOrdersQuery;
  const result = await listAdminOrders(req.user.id, query);
  res.status(200).json({ data: result });
});

export const getAdminOrder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const orderId = extractIdParam(req.params.id);
  orderIdParamSchema.parse({ id: orderId });
  const result = await getAdminOrderById(req.user.id, orderId);
  res.status(200).json({ data: result });
});

export const postAdminOrderStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const orderId = extractIdParam(req.params.id);
  orderIdParamSchema.parse({ id: orderId });
  const input = transitionOrderStatusSchema.parse(
    req.body ?? {}
  ) as TransitionOrderStatusInput;
  const result = await transitionAdminOrderStatus(req.user.id, orderId, input);
  res.status(200).json({ data: result });
});

export const postAdminOrderCancel = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const orderId = extractIdParam(req.params.id);
  orderIdParamSchema.parse({ id: orderId });
  const input = cancelOrderSchema.parse(req.body ?? {}) as CancelOrderInput;
  const result = await cancelAdminOrder(req.user.id, orderId, input);
  res.status(200).json({ data: result });
});
