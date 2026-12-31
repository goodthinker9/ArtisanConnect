import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import {
  addWishlistItem,
  listWishlist,
  removeWishlistItem,
  WishlistServiceDeps,
} from './wishlist.service';

export function createWishlistController(deps?: WishlistServiceDeps) {
  const getWishlist = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const result = await listWishlist(req.user.id, deps);
    res.status(200).json({ data: result });
  });

  const putWishlistItem = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const productId = String(req.params.productId);
    const result = await addWishlistItem(req.user.id, productId, deps);
    res.status(200).json({ data: result });
  });

  const deleteWishlistItem = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }
    const productId = String(req.params.productId);
    const result = await removeWishlistItem(req.user.id, productId, deps);
    res.status(200).json({ data: result });
  });

  return {
    getWishlist,
    putWishlistItem,
    deleteWishlistItem,
  };
}
