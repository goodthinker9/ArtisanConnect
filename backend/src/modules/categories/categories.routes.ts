import { NextFunction, Request, Response, Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import {
  deleteAdminCategory,
  getAdminCategories,
  getPublicCategories,
  getPublicCategory,
  patchAdminCategory,
  postAdminCategory,
} from './categories.controller';
import {
  categoryIdParamSchema,
  createCategorySchema,
  PROTECTED_CATEGORY_FIELDS,
  updateCategorySchema,
} from './categories.schemas';

function rejectProtectedCategoryFields(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const attemptedProtected = Object.keys(body).filter((key) =>
      PROTECTED_CATEGORY_FIELDS.has(key)
    );
    if (attemptedProtected.length > 0) {
      next(
        new AppError(
          403,
          'FORBIDDEN_FIELD_UPDATE',
          `Protected field(s) cannot be modified: ${attemptedProtected.join(', ')}.`
        )
      );
      return;
    }
  }
  next();
}

export const categoriesPublicRouter = Router();
categoriesPublicRouter.get('/', getPublicCategories);
categoriesPublicRouter.get('/:id', validateParams(categoryIdParamSchema), getPublicCategory);

export const categoriesAdminRouter = Router();
categoriesAdminRouter.use(requireAuth, requireRole('admin'));
categoriesAdminRouter.get('/', getAdminCategories);
categoriesAdminRouter.post(
  '/',
  rejectProtectedCategoryFields,
  validateBody(createCategorySchema),
  postAdminCategory
);
categoriesAdminRouter.patch(
  '/:id',
  validateParams(categoryIdParamSchema),
  rejectProtectedCategoryFields,
  validateBody(updateCategorySchema),
  patchAdminCategory
);
categoriesAdminRouter.delete(
  '/:id',
  validateParams(categoryIdParamSchema),
  deleteAdminCategory
);
