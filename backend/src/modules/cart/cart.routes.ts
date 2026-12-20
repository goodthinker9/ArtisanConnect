import { Router } from 'express';

import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import {
  deleteCartItem,
  deleteMyCart,
  getMyCart,
  patchCartItem,
  postCartItem,
} from './cart.controller';
import {
  addCartItemSchema,
  cartItemIdParamSchema,
  updateCartItemSchema,
} from './cart.schemas';

export const cartRouter = Router();

cartRouter.use(requireAuth, requireRole('customer'));

cartRouter.get('/', getMyCart);
cartRouter.post('/items', validateBody(addCartItemSchema), postCartItem);
cartRouter.patch(
  '/items/:itemId',
  validateParams(cartItemIdParamSchema),
  validateBody(updateCartItemSchema),
  patchCartItem
);
cartRouter.delete(
  '/items/:itemId',
  validateParams(cartItemIdParamSchema),
  deleteCartItem
);
cartRouter.delete('/', deleteMyCart);
