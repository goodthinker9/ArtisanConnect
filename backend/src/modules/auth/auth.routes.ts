import { Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { getAuthMe } from './auth.controller';

export const authRouter = Router();

authRouter.get('/me', requireAuth, getAuthMe);
