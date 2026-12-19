import { Request, Response } from 'express';
import multer from 'multer';

import { AppError, asyncHandler } from '../../utils/errors';
import { validateBody } from '../../middleware/validate';
import { documentIdParamSchema, listDocumentsQuerySchema, uploadDocumentMetadataSchema } from './artisanDocuments.schemas';
import {
  createArtisanDocument,
  createArtisanDocumentDownloadUrl,
  getArtisanDocument,
  listArtisanDocuments,
  toArtisanDocumentResponse,
} from './artisanDocuments.service';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
    fields: 10,
    fieldSize: 1024,
    parts: 20,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);
    if (!allowed.has(file.mimetype)) {
      cb(new AppError(400, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported file type.'));
      return;
    }
    cb(null, true);
  },
});

function handleMulterError(err: unknown): AppError {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new AppError(400, 'FILE_TOO_LARGE', 'Document exceeds the 10 MB size limit.');
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return new AppError(400, 'UNEXPECTED_FILE', 'Only one document file is allowed.');
    }
    return new AppError(400, 'UPLOAD_ERROR', 'Invalid upload request.');
  }
  if (err instanceof AppError) {
    return err;
  }
  return new AppError(400, 'UPLOAD_ERROR', 'Invalid upload request.');
}

export const uploadDocumentMiddleware = (
  req: Request,
  res: Response,
  next: (err?: unknown) => void
): void => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      next(handleMulterError(err));
      return;
    }
    next();
  });
};

export const postDocument = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'A document file is required.');
  }

  const metadata = uploadDocumentMetadataSchema.parse(req.body);
  const document = await createArtisanDocument(req.user.id, file, metadata);
  res.status(201).json({ data: { document: toArtisanDocumentResponse(document) } });
});

export const getDocuments = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const parsedQuery = listDocumentsQuerySchema.parse(req.query);
  const { documents, pagination } = await listArtisanDocuments(
    req.user.id,
    parsedQuery.page,
    parsedQuery.limit
  );
  res.status(200).json({
    data: { documents: documents.map(toArtisanDocumentResponse), pagination },
  });
});

export const getDocumentById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const documentId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const document = await getArtisanDocument(req.user.id, documentId);
  res.status(200).json({ data: { document: toArtisanDocumentResponse(document) } });
});

export const getDocumentDownload = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const documentId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const result = await createArtisanDocumentDownloadUrl(req.user.id, documentId);
  res.status(200).json({
    data: {
      signed_url: result.signedUrl,
      expires_in: result.expiresIn,
      document: toArtisanDocumentResponse(result.document),
    },
  });
});