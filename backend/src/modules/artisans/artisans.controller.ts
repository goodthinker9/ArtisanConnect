import { Request, Response } from 'express';
import multer from 'multer';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  CreateArtisanProfileInput,
  UpdateArtisanProfileInput,
  listArtisanReviewsQuerySchema,
  listPublicArtisansQuerySchema,
} from './artisans.schemas';
import {
  createArtisanProfile,
  getArtisanProfile,
  getMyArtisanReviews,
  getPublicArtisanById,
  listPublicArtisans,
  updateArtisanProfile,
  uploadArtisanProfileImage,
} from './artisans.service';

const ALLOWED_PROFILE_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const uploadProfileImage = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 10,
    fieldSize: 1024,
    parts: 20,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_PROFILE_IMAGE_MIME_TYPES.has(file.mimetype)) {
      cb(
        new AppError(
          400,
          'UNSUPPORTED_MEDIA_TYPE',
          'Only JPEG, PNG, and WebP images are supported.'
        )
      );
      return;
    }
    cb(null, true);
  },
});

function handleProfileImageMulterError(err: unknown): AppError {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new AppError(400, 'FILE_TOO_LARGE', 'Profile image exceeds the 5 MB size limit.');
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return new AppError(400, 'UNEXPECTED_FILE', 'Only one image file is allowed.');
    }
    return new AppError(400, 'UPLOAD_ERROR', 'Invalid image upload request.');
  }
  if (err instanceof AppError) {
    return err;
  }
  return new AppError(400, 'UPLOAD_ERROR', 'Invalid image upload request.');
}

export const uploadProfileImageMiddleware = (
  req: Request,
  res: Response,
  next: (err?: unknown) => void
): void => {
  uploadProfileImage.single('file')(req, res, (err) => {
    if (err) {
      next(handleProfileImageMulterError(err));
      return;
    }
    next();
  });
};

export const postMyArtisanProfileImage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'An image file is required.');
  }

  const profile = await uploadArtisanProfileImage(req.user.id, file);
  res.status(201).json({ data: { artisan_profile: profile } });
});

export const getPublicArtisans = asyncHandler(async (req: Request, res: Response) => {
  const query = listPublicArtisansQuerySchema.parse(req.query);
  const result = await listPublicArtisans(query);
  res.status(200).json({ data: result });
});

export const getPublicArtisan = asyncHandler(async (req: Request, res: Response) => {
  const artisanId = String(req.params.id);
  const artisan = await getPublicArtisanById(artisanId);
  res.status(200).json({ data: { artisan } });
});

export const getMyArtisanProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const profile = await getArtisanProfile(req.user.id);
  res.status(200).json({ data: { artisan_profile: profile } });
});

export const postMyArtisanProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const profile = await createArtisanProfile(
    req.user.id,
    req.body as CreateArtisanProfileInput
  );
  res.status(201).json({ data: { artisan_profile: profile } });
});

export const patchMyArtisanProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const profile = await updateArtisanProfile(
    req.user.id,
    req.body as UpdateArtisanProfileInput
  );
  res.status(200).json({ data: { artisan_profile: profile } });
});

export const getMyArtisanReviewsHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const parsedQuery = listArtisanReviewsQuerySchema.parse(req.query);
  const result = await getMyArtisanReviews(
    req.user.id,
    parsedQuery.page,
    parsedQuery.limit
  );
  res.status(200).json({ data: { reviews: result.reviews, pagination: result.pagination } });
});