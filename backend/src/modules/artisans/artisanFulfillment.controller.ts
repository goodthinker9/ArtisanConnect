import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import { artisanOrdersQuerySchema } from './artisanFulfillment.schemas';
import {
  acceptArtisanFulfillment,
  getArtisanOrderDetail,
  listArtisanOrders,
  markArtisanFulfillmentReady,
  prepareArtisanFulfillment,
  rejectArtisanFulfillment,
} from './artisanFulfillment.service';

function requireUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return req.user.id;
}

export const listArtisanOrdersHandler = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const query = artisanOrdersQuerySchema.parse(req.query);
  const result = await listArtisanOrders(userId, query);
  res.status(200).json(result);
});

export const getArtisanOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const result = await getArtisanOrderDetail(userId, String(req.params.orderId));
  res.status(200).json(result);
});

export const acceptArtisanFulfillmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const result = await acceptArtisanFulfillment(userId, String(req.params.orderId), String(req.params.orderItemId), req.body);
  res.status(200).json(result);
});

export const rejectArtisanFulfillmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const result = await rejectArtisanFulfillment(userId, String(req.params.orderId), String(req.params.orderItemId), req.body);
  res.status(200).json(result);
});

export const prepareArtisanFulfillmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const result = await prepareArtisanFulfillment(userId, String(req.params.orderId), String(req.params.orderItemId), req.body);
  res.status(200).json(result);
});

export const markReadyArtisanFulfillmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const result = await markArtisanFulfillmentReady(userId, String(req.params.orderId), String(req.params.orderItemId), req.body);
  res.status(200).json(result);
});