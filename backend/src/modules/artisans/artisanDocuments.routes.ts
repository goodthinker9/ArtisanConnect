import { NextFunction, Request, Response, Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import {
  getDocumentById,
  getDocumentDownload,
  getDocuments,
  postDocument,
  uploadDocumentMiddleware,
} from './artisanDocuments.controller';
import {
  documentIdParamSchema,
  uploadDocumentMetadataSchema,
} from './artisanDocuments.schemas';

export const artisanDocumentsRouter = Router();

artisanDocumentsRouter.use(requireAuth);

artisanDocumentsRouter.get('/', getDocuments);

artisanDocumentsRouter.post(
  '/',
  uploadDocumentMiddleware,
  validateBody(uploadDocumentMetadataSchema),
  postDocument
);

artisanDocumentsRouter.get(
  '/:id',
  validateParams(documentIdParamSchema),
  getDocumentById
);

artisanDocumentsRouter.get(
  '/:id/download',
  validateParams(documentIdParamSchema),
  getDocumentDownload
);

// Multer error handler for this router
artisanDocumentsRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message },
    });
    return;
  }
  next(err);
});