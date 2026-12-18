import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import { validateBody, validateParams } from '../../middleware/validate';
import {
  approveVerificationSchema,
  listVerificationsQuerySchema,
  profileIdParamSchema,
  rejectVerificationSchema,
  reopenVerificationSchema,
  suspendVerificationSchema,
} from './artisanVerifications.schemas';
import {
  approveVerification,
  getVerificationDetail,
  listVerificationQueue,
  rejectVerification,
  reopenVerification,
  suspendVerification,
} from './artisanVerifications.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getVerifications = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const query = listVerificationsQuerySchema.parse(req.query);
  const result = await listVerificationQueue(req.user.id, query);
  res.status(200).json({ data: result });
});

export const getVerification = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const profileId = extractIdParam(req.params.profileId);
  const result = await getVerificationDetail(req.user.id, profileId);
  res.status(200).json({ data: result });
});

export const postApprove = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const profileId = extractIdParam(req.params.profileId);
  const input = approveVerificationSchema.parse(req.body ?? {});
  const result = await approveVerification(req.user.id, profileId, input);
  res.status(200).json({ data: result });
});

export const postReject = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const profileId = extractIdParam(req.params.profileId);
  const input = rejectVerificationSchema.parse(req.body ?? {});
  const result = await rejectVerification(req.user.id, profileId, input);
  res.status(200).json({ data: result });
});

export const postSuspend = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const profileId = extractIdParam(req.params.profileId);
  const input = suspendVerificationSchema.parse(req.body ?? {});
  const result = await suspendVerification(req.user.id, profileId, input);
  res.status(200).json({ data: result });
});

export const postReopen = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const profileId = extractIdParam(req.params.profileId);
  const input = reopenVerificationSchema.parse(req.body ?? {});
  const result = await reopenVerification(req.user.id, profileId, input);
  res.status(200).json({ data: result });
});