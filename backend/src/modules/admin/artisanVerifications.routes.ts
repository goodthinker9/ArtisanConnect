import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateParams } from '../../middleware/validate';
import {
  getVerification,
  getVerifications,
  postApprove,
  postReject,
  postReopen,
  postSuspend,
} from './artisanVerifications.controller';
import { profileIdParamSchema } from './artisanVerifications.schemas';

export const artisanVerificationsRouter = Router();

artisanVerificationsRouter.use(requireAuth, requireRole('admin'));

artisanVerificationsRouter.get('/', getVerifications);

artisanVerificationsRouter.get(
  '/:profileId',
  validateParams(profileIdParamSchema),
  getVerification
);

artisanVerificationsRouter.post(
  '/:profileId/approve',
  validateParams(profileIdParamSchema),
  postApprove
);

artisanVerificationsRouter.post(
  '/:profileId/reject',
  validateParams(profileIdParamSchema),
  postReject
);

artisanVerificationsRouter.post(
  '/:profileId/suspend',
  validateParams(profileIdParamSchema),
  postSuspend
);

artisanVerificationsRouter.post(
  '/:profileId/reopen',
  validateParams(profileIdParamSchema),
  postReopen
);