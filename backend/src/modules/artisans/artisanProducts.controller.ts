import { Request, Response } from 'express';
import multer from 'multer';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  CreateProductInput,
  UpdateProductInput,
  UpdateProductStockInput,
  productIdParamSchema,
  productImageIdParamSchema,
  listArtisanProductsQuerySchema,
  uploadProductImageMetadataSchema,
} from './artisanProducts.schemas';
import {
  addArtisanProductImage,
  archiveArtisanProduct,
  createArtisanProduct,
  deleteArtisanProductImage,
  getArtisanProduct,
  listArtisanProducts,
  setPrimaryArtisanProductImage,
  submitArtisanProduct,
  updateArtisanProduct,
  updateArtisanProductStock,
} from './artisanProducts.service';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const uploadProductImage = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 10,
    fieldSize: 2048,
    parts: 20,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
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

function handleProductImageMulterError(err: unknown): AppError {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new AppError(400, 'FILE_TOO_LARGE', 'Product image exceeds the 5 MB size limit.');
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

export const uploadProductImageMiddleware = (
  req: Request,
  res: Response,
  next: (err?: unknown) => void
): void => {
  uploadProductImage.single('file')(req, res, (err) => {
    if (err) {
      next(handleProductImageMulterError(err));
      return;
    }
    next();
  });
};

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getArtisanProducts = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const query = listArtisanProductsQuerySchema.parse(req.query);
  const result = await listArtisanProducts(req.user.id, query.page, query.limit);
  res.status(200).json({ data: result });
});

export const postArtisanProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const product = await createArtisanProduct(req.user.id, req.body as CreateProductInput);
  res.status(201).json({ data: { product } });
});

export const getArtisanProductById = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await getArtisanProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});

export const patchArtisanProduct = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await updateArtisanProduct(req.user.id, productId, req.body as UpdateProductInput);
  res.status(200).json({ data: { product } });
});

export const patchArtisanProductStock = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await updateArtisanProductStock(
    req.user.id,
    productId,
    req.body as UpdateProductStockInput
  );
  res.status(200).json({ data: { product, variant: product.default_variant } });
});

export const submitArtisanProductHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await submitArtisanProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});

export const archiveArtisanProductHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });
  const product = await archiveArtisanProduct(req.user.id, productId);
  res.status(200).json({ data: { product } });
});

export const postArtisanProductImage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  const productId = extractIdParam(req.params.id);
  productIdParamSchema.parse({ id: productId });

  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'An image file is required.');
  }

  const metadata = uploadProductImageMetadataSchema.parse(req.body ?? {});
  const result = await addArtisanProductImage(req.user.id, productId, file, metadata);
  res.status(201).json({ data: result });
});

export const patchPrimaryArtisanProductImage = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    const productId = extractIdParam(req.params.id);
    const imageId = extractIdParam(req.params.imageId);
    productImageIdParamSchema.parse({ id: productId, imageId });

    const result = await setPrimaryArtisanProductImage(req.user.id, productId, imageId);
    res.status(200).json({ data: result });
  }
);

export const deleteArtisanProductImageHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    const productId = extractIdParam(req.params.id);
    const imageId = extractIdParam(req.params.imageId);
    productImageIdParamSchema.parse({ id: productId, imageId });

    const result = await deleteArtisanProductImage(req.user.id, productId, imageId);
    res.status(200).json({ data: result });
  }
);