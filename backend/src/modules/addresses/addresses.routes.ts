import { Router } from 'express';

import { requireAuth } from '../../middleware/auth';
import { validateBody, validateParams } from '../../middleware/validate';
import {
  deleteAddress,
  getAddress,
  getAddresses,
  patchAddress,
  postAddress,
} from './addresses.controller';
import {
  addressIdParamSchema,
  createAddressSchema,
  updateAddressSchema,
} from './addresses.schemas';

export const addressesRouter = Router();

addressesRouter.use(requireAuth);

addressesRouter.get('/', getAddresses);
addressesRouter.get('/:id', validateParams(addressIdParamSchema), getAddress);
addressesRouter.post('/', validateBody(createAddressSchema), postAddress);
addressesRouter.patch(
  '/:id',
  validateParams(addressIdParamSchema),
  validateBody(updateAddressSchema),
  patchAddress
);
addressesRouter.delete('/:id', validateParams(addressIdParamSchema), deleteAddress);
