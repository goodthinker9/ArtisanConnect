import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import { RegisterDevicePushTokenInput } from './devicePushTokens.schemas';

export interface DevicePushTokenRecord {
  id: string;
  expo_push_token: string;
  platform: string;
  device_id: string | null;
  app_version: string | null;
  is_active: boolean;
  last_registered_at: string;
  created_at: string;
  updated_at: string;
}

const TOKEN_COLUMNS = `id, expo_push_token, platform, device_id, app_version, is_active, last_registered_at, created_at, updated_at`;

function mapRow(row: any): DevicePushTokenRecord {
  return {
    id: row.id,
    expo_push_token: row.expo_push_token,
    platform: row.platform,
    device_id: row.device_id ?? null,
    app_version: row.app_version ?? null,
    is_active: row.is_active,
    last_registered_at: row.last_registered_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

export async function registerDevicePushToken(
  userId: string,
  input: RegisterDevicePushTokenInput
): Promise<DevicePushTokenRecord> {
  return withAuthenticatedUser(userId, async (client: PoolClient) => {
    const existingRes = await client.query<{ user_id: string }>(
      `SELECT user_id
       FROM public.device_push_tokens
       WHERE expo_push_token = $1`,
      [input.expoPushToken]
    );

    const existingOwner = existingRes.rows[0]?.user_id;
    if (existingOwner && existingOwner !== userId) {
      throw new AppError(
        409,
        'PUSH_TOKEN_ALREADY_REGISTERED',
        'This push token is already registered to another account.'
      );
    }

    try {
      const result = await client.query(
        `INSERT INTO public.device_push_tokens (
           user_id,
           expo_push_token,
           platform,
           device_id,
           app_version,
           is_active,
           last_registered_at,
           failure_count,
           disabled_reason
         )
         VALUES ($1, $2, $3, $4, $5, TRUE, timezone('utc', now()), 0, NULL)
         ON CONFLICT (user_id, expo_push_token) DO UPDATE SET
           platform = EXCLUDED.platform,
           device_id = EXCLUDED.device_id,
           app_version = EXCLUDED.app_version,
           is_active = TRUE,
           last_registered_at = timezone('utc', now()),
           failure_count = CASE
             WHEN public.device_push_tokens.is_active = FALSE THEN 0
             ELSE public.device_push_tokens.failure_count
           END,
           disabled_reason = CASE
             WHEN public.device_push_tokens.is_active = FALSE THEN NULL
             ELSE public.device_push_tokens.disabled_reason
           END,
           updated_at = timezone('utc', now())
         RETURNING ${TOKEN_COLUMNS}`,
        [
          userId,
          input.expoPushToken,
          input.platform,
          input.deviceId ?? null,
          input.appVersion ?? null,
        ]
      );

      return mapRow(result.rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AppError(
          409,
          'PUSH_TOKEN_ALREADY_REGISTERED',
          'This push token is already registered to another account.'
        );
      }
      throw err;
    }
  });
}

export async function removeDevicePushToken(
  userId: string,
  tokenId: string
): Promise<{ id: string }> {
  const deleted = await withAuthenticatedUser(userId, async (client: PoolClient) => {
    const result = await client.query<{ id: string }>(
      `DELETE FROM public.device_push_tokens
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [tokenId, userId]
    );
    return result.rows[0] ?? null;
  });

  if (!deleted) {
    throw new AppError(
      404,
      'DEVICE_PUSH_TOKEN_NOT_FOUND',
      'Device push token not found.'
    );
  }

  return deleted;
}
