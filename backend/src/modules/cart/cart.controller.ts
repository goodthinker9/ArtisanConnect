import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  AddCartItemInput,
  addCartItemSchema,
  cartItemIdParamSchema,
  UpdateCartItemInput,
  updateCartItemSchema,
} from './cart.schemas';
import {
  addCustomerCartItem,
  clearCustomerCart,
  deleteCustomerCartItem,
  getCustomerCart,
  updateCustomerCartItem,
} from './cart.service';

function extractParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getMyCart = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const cart = await getCustomerCart(req.user.id);
  res.status(200).json({ data: { cart } });
});

export const postCartItem = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const input = addCartItemSchema.parse(req.body) as AddCartItemInput;
  const result = await addCustomerCartItem(req.user.id, input);
  res.status(201).json({ data: result });
});

export const patchCartItem = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const itemId = extractParam(req.params.itemId);
  cartItemIdParamSchema.parse({ itemId });
  const input = updateCartItemSchema.parse(req.body) as UpdateCartItemInput;
  const cart = await updateCustomerCartItem(req.user.id, itemId, input);
  res.status(200).json({ data: { cart } });
});

export const deleteCartItem = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const itemId = extractParam(req.params.itemId);
  cartItemIdParamSchema.parse({ itemId });
  const result = await deleteCustomerCartItem(req.user.id, itemId);
  res.status(200).json({ data: result });
});

export const deleteMyCart = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const result = await clearCustomerCart(req.user.id);
  res.status(200).json({ data: result });
});
