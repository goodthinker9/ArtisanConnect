import { Request, Response } from 'express';

import { asyncHandler } from '../../utils/errors';
import {
  ListPublicProductsQuery,
  listPublicProductsQuerySchema,
  publicProductIdParamSchema,
} from './products.schemas';
import { getPublicProductById, listPublicProducts } from './products.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getPublicProducts = asyncHandler(async (req: Request, res: Response) => {
  const query = listPublicProductsQuerySchema.parse(req.query) as ListPublicProductsQuery;
  const result = await listPublicProducts(query);
  res.status(200).json({ data: result });
});

export const getPublicProduct = asyncHandler(async (req: Request, res: Response) => {
  const productId = extractIdParam(req.params.id);
  publicProductIdParamSchema.parse({ id: productId });
  const product = await getPublicProductById(productId);
  res.status(200).json({ data: { product } });
});
