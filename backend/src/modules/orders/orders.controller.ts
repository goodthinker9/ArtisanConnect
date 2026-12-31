import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  cancelCustomerOrderSchema,
  CreateCustomerOrderInput,
  createCustomerOrderSchema,
  CustomerOrdersQuery,
  customerOrdersQuerySchema,
  orderIdParamSchema,
} from './orders.schemas';
import {
  cancelCustomerOrder,
  createCustomerOrder,
  getCustomerOrderById,
  listCustomerOrders,
} from './orders.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const postOrder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const input = createCustomerOrderSchema.parse(req.body) as CreateCustomerOrderInput;
  const result = await createCustomerOrder(req.user.id, input);
  res.status(201).json({ data: result });
});

export const getMyOrders = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const query = customerOrdersQuerySchema.parse(req.query) as CustomerOrdersQuery;
  const result = await listCustomerOrders(req.user.id, query);
  res.status(200).json({ data: result });
});

export const getMyOrder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const orderId = extractIdParam(req.params.id);
  orderIdParamSchema.parse({ id: orderId });
  const result = await getCustomerOrderById(req.user.id, orderId);
  res.status(200).json({ data: result });
});

export const postCancelMyOrder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const orderId = extractIdParam(req.params.id);
  orderIdParamSchema.parse({ id: orderId });
  const body = cancelCustomerOrderSchema.parse(req.body);
  const result = await cancelCustomerOrder(req.user.id, orderId, body.reason ?? null);
  res.status(200).json({ data: result });
});
