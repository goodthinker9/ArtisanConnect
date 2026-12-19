import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  CreateProductInput,
  UpdateProductInput,
  productIdParamSchema,
  listArtisanProductsQuerySchema,
  createProductSchema,
  updateProductSchema,
} from './artisanProducts.schemas';
import {
  archiveArtisanProduct,
  createArtisanProduct,
  getArtisanProduct,
  listArtisanProducts,
  submitArtisanProduct,
  updateArtisanProduct,
} from './artisanProducts.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getArtisanProducts = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const query = listArtisanProductsQuerySchema.parse(req.query);
  const result = await listArtisanProducts(req.user.id, query.page, query.limit);
  res.status(200).json({ data: result });
});

export const postArtisanProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const product = await createArtisanProduct(req.user.id, req.body as CreateProductInput);
  res.status(201).json({ data: { product } });
});

export const getArtisanProductById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await getArtisanProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});

export const patchArtisanProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await updateArtisanProduct(req.user.id, productId, req.body as UpdateProductInput);
  res.status(200).json({ data: { product } });
});

export const submitArtisanProductHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await submitArtisanProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});

export const archiveArtisanProductHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await archiveArtisanProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});