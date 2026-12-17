import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  adminCategoriesQuerySchema,
  CreateCategoryInput,
  publicCategoriesQuerySchema,
  UpdateCategoryInput,
} from './categories.schemas';
import {
  createAdminCategory,
  deactivateAdminCategory,
  getPublicCategoryById,
  listAdminCategories,
  listPublicCategories,
  updateAdminCategory,
} from './categories.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getPublicCategories = asyncHandler(async (req: Request, res: Response) => {
  const query = publicCategoriesQuerySchema.parse(req.query);
  const result = await listPublicCategories(query);
  res.status(200).json({ data: result });
});

export const getPublicCategory = asyncHandler(async (req: Request, res: Response) => {
  const category = await getPublicCategoryById(extractIdParam(req.params.id));
  res.status(200).json({ data: { category } });
});

export const getAdminCategories = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const query = adminCategoriesQuerySchema.parse(req.query);
  const result = await listAdminCategories(req.user.id, query);
  res.status(200).json({ data: result });
});

export const postAdminCategory = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const category = await createAdminCategory(
    req.user.id,
    req.body as CreateCategoryInput
  );
  res.status(201).json({ data: { category } });
});

export const patchAdminCategory = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const category = await updateAdminCategory(
    req.user.id,
    extractIdParam(req.params.id),
    req.body as UpdateCategoryInput
  );
  res.status(200).json({ data: { category } });
});

export const deleteAdminCategory = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const category = await deactivateAdminCategory(
    req.user.id,
    extractIdParam(req.params.id)
  );
  res.status(200).json({ data: { category, deactivated: true } });
});
