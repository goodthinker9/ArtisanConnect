import { Router } from 'express';

import { validateParams, validateQuery } from '../../middleware/validate';
import { getPublicProduct, getPublicProducts } from './products.controller';
import {
  listPublicProductsQuerySchema,
  publicProductIdParamSchema,
} from './products.schemas';

export const publicProductsRouter = Router();

publicProductsRouter.get('/', validateQuery(listPublicProductsQuerySchema), getPublicProducts);

publicProductsRouter.get('/:id', validateParams(publicProductIdParamSchema), getPublicProduct);
