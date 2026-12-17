import { withAuthenticatedUser } from '../../config/db';
import { AuthenticatedUser } from '../../types/express';
import { AppError } from '../../utils/errors';
import { UpdateProfileInput } from './users.schemas';

export async function getUserProfile(userId: string): Promise<AuthenticatedUser> {
  const user = await withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<AuthenticatedUser>(
      `SELECT id, email, full_name, phone_number, role, account_status, avatar_path, created_at, updated_at
       FROM public.users
       WHERE id = $1`,
      [userId]
    );
    return result.rows[0] ?? null;
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found.');
  }

  return user;
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput
): Promise<AuthenticatedUser> {
  const setClauses: string[] = [];
  const values: unknown[] = [];

  if (input.full_name !== undefined) {
    values.push(input.full_name);
    setClauses.push(`full_name = $${values.length}`);
  }
  if (input.phone_number !== undefined) {
    values.push(input.phone_number);
    setClauses.push(`phone_number = $${values.length}`);
  }
  if (input.avatar_path !== undefined) {
    values.push(input.avatar_path);
    setClauses.push(`avatar_path = $${values.length}`);
  }

  values.push(userId);
  const idParam = `$${values.length}`;

  const updated = await withAuthenticatedUser(userId, async (client) => {
    const result = await client.query<AuthenticatedUser>(
      `UPDATE public.users
       SET ${setClauses.join(', ')}
       WHERE id = ${idParam}
       RETURNING id, email, full_name, phone_number, role, account_status, avatar_path, created_at, updated_at`,
      values
    );
    return result.rows[0] ?? null;
  });

  if (!updated) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found.');
  }

  return updated;
}
