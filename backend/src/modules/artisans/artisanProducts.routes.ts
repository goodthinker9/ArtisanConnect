import { NextFunction, Request, Response, Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import {
  archiveArtisanProductHandler,
  getArtisanProductById,
  getArtisanProducts,
  patchArtisanProduct,
  postArtisanProduct,
  submitArtisanProductHandler,
} from './artisanProducts.controller';
import {
  PROTECTED_PRODUCT_FIELDS,
  createProductSchema,
  listArtisanProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from './artisanProducts.schemas';

function rejectProtectedProductFields(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const attemptedProtected = Object.keys(body).filter((key) =>
      PROTECTED_PRODUCT_FIELDS.has(key)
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

export const artisanProductsRouter = Router();

artisanProductsRouter.use(requireAuth);

artisanProductsRouter.get('/', validateQuery(listArtisanProductsQuerySchema), getArtisanProducts);

artisanProductsRouter.post(
  '/',
  rejectProtectedProductFields,
  validateBody(createProductSchema),
  postArtisanProduct
);

artisanProductsRouter.get('/:id', validateParams(productIdParamSchema), getArtisanProductById);

artisanProductsRouter.patch(
  '/:id',
  validateParams(productIdParamSchema),
  rejectProtectedProductFields,
  validateBody(updateProductSchema),
  patchArtisanProduct
);

artisanProductsRouter.post(
  '/:id/submit',
  validateParams(productIdParamSchema),
  submitArtisanProductHandler
);

artisanProductsRouter.patch(
  '/:id/archive',
  validateParams(productIdParamSchema),
  archiveArtisanProductHandler
);