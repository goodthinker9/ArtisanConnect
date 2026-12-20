import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  AdminOrdersQuery,
  adminOrdersQuerySchema,
  orderIdParamSchema,
} from './adminOrders.schemas';
import { getAdminOrderById, listAdminOrders } from './adminOrders.service';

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
