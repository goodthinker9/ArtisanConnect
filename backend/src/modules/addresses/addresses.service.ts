import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import { CreateAddressInput, UpdateAddressInput } from './addresses.schemas';

export interface AddressRecord {
  id: string;
  user_id: string;
  label: string | null;
  recipient_name: string;
  phone_number: string;
  region: string;
  city: string;
  street_address: string;
  delivery_instructions: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

const ADDRESS_COLUMNS = `id, user_id, label, recipient_name, phone_number, region, city, street_address, delivery_instructions, is_default, created_at, updated_at`;

export async function listUserAddresses(userId: string): Promise<AddressRecord[]> {
  return withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<AddressRecord>(
      `SELECT ${ADDRESS_COLUMNS}
       FROM public.addresses
       WHERE user_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [userId]
    );
    return result.rows;
  });
}

export async function getUserAddressById(
  userId: string,
  addressId: string
): Promise<AddressRecord> {
  const address = await withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<AddressRecord>(
      `SELECT ${ADDRESS_COLUMNS}
       FROM public.addresses
       WHERE id = $1 AND user_id = $2`,
      [addressId, userId]
    );
    return result.rows[0] ?? null;
  });

  if (!address) {
    throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found.');
  }

  return address;
}

export async function createUserAddress(
  userId: string,
  input: CreateAddressInput
): Promise<AddressRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    if (input.is_default) {
      await client.query(
        `UPDATE public.addresses
         SET is_default = FALSE
         WHERE user_id = $1 AND is_default = TRUE`,
        [userId]
      );
    }

    const result = await client.query<AddressRecord>(
      `INSERT INTO public.addresses (
         user_id,
         label,
         recipient_name,
         phone_number,
         region,
         city,
         street_address,
         delivery_instructions,
         is_default
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING ${ADDRESS_COLUMNS}`,
      [
        userId,
        input.label ?? null,
        input.recipient_name,
        input.phone_number,
        input.region,
        input.city,
        input.street_address,
        input.delivery_instructions ?? null,
        input.is_default,
      ]
    );

    return result.rows[0];
  });
}

export async function updateUserAddress(
  userId: string,
  addressId: string,
  input: UpdateAddressInput
): Promise<AddressRecord> {
  const updated = await withAuthenticatedUser(userId, async (client) => {
    const existingRes = await client.query<{ id: string }>(
      `SELECT id FROM public.addresses WHERE id = $1 AND user_id = $2`,
      [addressId, userId]
    );

    if (existingRes.rows.length === 0) {
      return null;
    }

    if (input.is_default === true) {
      await client.query(
        `UPDATE public.addresses
         SET is_default = FALSE
         WHERE user_id = $1 AND is_default = TRUE AND id <> $2`,
        [userId, addressId]
      );
    }

    const setClauses: string[] = [];
    const values: unknown[] = [];

    const assign = (col: string, val: unknown) => {
      values.push(val);
      setClauses.push(`${col} = $${values.length}`);
    };

    if (input.label !== undefined) assign('label', input.label);
    if (input.recipient_name !== undefined) assign('recipient_name', input.recipient_name);
    if (input.phone_number !== undefined) assign('phone_number', input.phone_number);
    if (input.region !== undefined) assign('region', input.region);
    if (input.city !== undefined) assign('city', input.city);
    if (input.street_address !== undefined) assign('street_address', input.street_address);
    if (input.delivery_instructions !== undefined) {
      assign('delivery_instructions', input.delivery_instructions);
    }
    if (input.is_default !== undefined) assign('is_default', input.is_default);

    values.push(addressId);
    const idParam = `$${values.length}`;
    values.push(userId);
    const userParam = `$${values.length}`;

    const result = await client.query<AddressRecord>(
      `UPDATE public.addresses
       SET ${setClauses.join(', ')}
       WHERE id = ${idParam} AND user_id = ${userParam}
       RETURNING ${ADDRESS_COLUMNS}`,
      values
    );

    return result.rows[0] ?? null;
  });

  if (!updated) {
    throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found.');
  }

  return updated;
}

export async function deleteUserAddress(
  userId: string,
  addressId: string
): Promise<{ id: string }> {
  const deleted = await withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<{ id: string }>(
      `DELETE FROM public.addresses
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [addressId, userId]
    );
    return result.rows[0] ?? null;
  });

  if (!deleted) {
    throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found.');
  }

  return deleted;
}
