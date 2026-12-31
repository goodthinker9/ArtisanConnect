import { Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateParams } from '../../middleware/validate';
import { createWishlistController } from './wishlist.controller';
import { wishlistProductIdParamSchema } from './wishlist.schemas';
import { WishlistServiceDeps } from './wishlist.service';

export function createWishlistRouter(deps?: WishlistServiceDeps): Router {
  const router = Router();
  const controller = createWishlistController(deps);

  router.use(requireAuth);

  router.get('/', controller.getWishlist);
  router.put(
    '/:productId',
    validateParams(wishlistProductIdParamSchema),
    controller.putWishlistItem
  );
  router.delete(
    '/:productId',
    validateParams(wishlistProductIdParamSchema),
    controller.deleteWishlistItem
  );

  return router;
}

export const wishlistRouter = createWishlistRouter();
