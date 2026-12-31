import { NextFunction, Request, Response, Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import {
  getMyArtisanProfile,
  getMyArtisanReviewsHandler,
  getPublicArtisan,
  getPublicArtisans,
  patchMyArtisanProfile,
  postMyArtisanProfile,
  postMyArtisanProfileImage,
  uploadProfileImageMiddleware,
} from './artisans.controller';
import {
  PROTECTED_ARTISAN_FIELDS,
  createArtisanProfileSchema,
  listArtisanReviewsQuerySchema,
  listPublicArtisansQuerySchema,
  publicArtisanIdParamSchema,
  updateArtisanProfileSchema,
} from './artisans.schemas';

function rejectProtectedArtisanFields(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const attemptedProtected = Object.keys(body).filter((key) =>
      PROTECTED_ARTISAN_FIELDS.has(key)
    );
    if (attemptedProtected.length > 0) {
      next(
        new AppError(
          403,
          'FORBIDDEN_FIELD_UPDATE',
          `Protected field(s) cannot be modified by users: ${attemptedProtected.join(', ')}.`
        )
      );
      return;
    }
  }
  next();
}

export const publicArtisansRouter = Router();
publicArtisansRouter.get(
  '/',
  validateQuery(listPublicArtisansQuerySchema),
  getPublicArtisans
);
publicArtisansRouter.get(
  '/:id',
  validateParams(publicArtisanIdParamSchema),
  getPublicArtisan
);

export const artisansRouter = Router();

artisansRouter.use(requireAuth);

artisansRouter.get('/me', getMyArtisanProfile);
artisansRouter.get('/me/reviews', validateQuery(listArtisanReviewsQuerySchema), getMyArtisanReviewsHandler);
artisansRouter.post(
  '/me',
  rejectProtectedArtisanFields,
  validateBody(createArtisanProfileSchema),
  postMyArtisanProfile
);
artisansRouter.patch(
  '/me',
  rejectProtectedArtisanFields,
  validateBody(updateArtisanProfileSchema),
  patchMyArtisanProfile
);

artisansRouter.post(
  '/me/profile-image',
  uploadProfileImageMiddleware,
  postMyArtisanProfileImage
);

// Multer error handler for this router
artisansRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message },
    });
    return;
  }
  next(err);
});