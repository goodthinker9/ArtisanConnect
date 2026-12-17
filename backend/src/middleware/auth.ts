import { NextFunction, Request, RequestHandler, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';

import { withAuthenticatedUser } from '../config/db';
import { env } from '../config/env';
import { AuthenticatedUser, UserRole } from '../types/express';
import { AppError } from '../utils/errors';

const jwks = createRemoteJWKSet(new URL(env.SUPABASE_JWKS_URL));
const uuidSchema = z.string().uuid();

function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new AppError(401, 'UNAUTHORIZED', 'Missing Authorization header.');
  }
  const [scheme, token, ...rest] = authHeader.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) {
    throw new AppError(
      401,
      'UNAUTHORIZED',
      'Authorization header must use Bearer token format.'
    );
  }
  return token;
}

/**
 * Verifies a Supabase Auth access token using the project's JWKS endpoint,
 * then loads the authoritative user role and account_status from public.users.
 * Rejects missing/invalid tokens (401) and non-active accounts (403).
 */
export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req.headers.authorization);

    let sub: string | undefined;
    try {
      const verified = await jwtVerify(token, jwks, {
        issuer: `${env.SUPABASE_URL}/auth/v1`,
        audience: 'authenticated',
      });
      sub = verified.payload.sub;
    } catch {
      throw new AppError(
        401,
        'INVALID_TOKEN',
        'Invalid or expired authentication token.'
      );
    }

    const parsedSub = uuidSchema.safeParse(sub);
    if (!parsedSub.success) {
      throw new AppError(401, 'INVALID_TOKEN', 'Token subject is invalid.');
    }

    const user = await withAuthenticatedUser(parsedSub.data, async (client) => {
      const res = await client.query<AuthenticatedUser>(
        `SELECT id, email, full_name, phone_number, role, account_status, avatar_path, created_at, updated_at
         FROM public.users
         WHERE id = $1`,
        [parsedSub.data]
      );
      return res.rows[0] ?? null;
    });

    if (!user) {
      throw new AppError(
        401,
        'USER_NOT_FOUND',
        'Authenticated user profile does not exist.'
      );
    }

    if (user.account_status !== 'active') {
      throw new AppError(
        403,
        'ACCOUNT_INACTIVE',
        `Account is ${user.account_status} and cannot access this resource.`
      );
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN_ROLE',
          'You do not have the required role for this operation.'
        )
      );
      return;
    }
    next();
  };
}
