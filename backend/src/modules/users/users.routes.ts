import { NextFunction, Request, Response, Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { getMyProfile, patchMyProfile } from './users.controller';
import { PROTECTED_USER_FIELDS, updateProfileSchema } from './users.schemas';

function rejectProtectedUserFields(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const attemptedProtected = Object.keys(body).filter((key) =>
      PROTECTED_USER_FIELDS.has(key)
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

export const usersRouter = Router();

usersRouter.use(requireAuth);

usersRouter.get('/me', getMyProfile);
usersRouter.patch(
  '/me',
  rejectProtectedUserFields,
  validateBody(updateProfileSchema),
  patchMyProfile
);
