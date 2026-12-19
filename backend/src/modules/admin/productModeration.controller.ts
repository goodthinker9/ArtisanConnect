import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  AdminProductsQuery,
  ApproveProductInput,
  RejectProductInput,
  adminProductsQuerySchema,
  approveProductSchema,
  productIdParamSchema,
  rejectProductSchema,
} from './productModeration.schemas';
import {
  approveAdminProduct,
  getAdminProduct,
  listAdminProducts,
  rejectAdminProduct,
} from './productModeration.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getAdminProducts = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const query = adminProductsQuerySchema.parse(req.query) as AdminProductsQuery;
  const result = await listAdminProducts(req.user.id, query);
  res.status(200).json({ data: result });
});

export const getAdminProductById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await getAdminProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});

export const approveAdminProductHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const input = approveProductSchema.parse(req.body ?? {}) as ApproveProductInput;
  const product = await approveAdminProduct(req.user.id, productId, input);
  res.status(200).json({ data: { product } });
});

export const rejectAdminProductHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const input = rejectProductSchema.parse(req.body ?? {}) as RejectProductInput;
  const product = await rejectAdminProduct(req.user.id, productId, input);
  res.status(200).json({ data: { product } });
});