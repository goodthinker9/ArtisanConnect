import { Request, Response } from 'express';

import { AppError, asyncHandler } from '../../utils/errors';
import { CreateAddressInput, UpdateAddressInput } from './addresses.schemas';
import {
  createUserAddress,
  deleteUserAddress,
  getUserAddressById,
  listUserAddresses,
  updateUserAddress,
} from './addresses.service';

function extractIdParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
}

export const getAddresses = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const addresses = await listUserAddresses(req.user.id);
  res.status(200).json({ data: { addresses } });
});

export const getAddress = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const address = await getUserAddressById(req.user.id, extractIdParam(req.params.id));
  res.status(200).json({ data: { address } });
});

export const postAddress = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const address = await createUserAddress(req.user.id, req.body as CreateAddressInput);
  res.status(201).json({ data: { address } });
});

export const patchAddress = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const address = await updateUserAddress(
    req.user.id,
    extractIdParam(req.params.id),
    req.body as UpdateAddressInput
  );
  res.status(200).json({ data: { address } });
});

export const deleteAddress = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  const deleted = await deleteUserAddress(req.user.id, extractIdParam(req.params.id));
  res.status(200).json({ data: { deleted: true, id: deleted.id } });
});
