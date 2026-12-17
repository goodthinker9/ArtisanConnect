import { Request, Response } from 'express';

import { withAuthenticatedUser } from '../../config/db';
import { AppError, asyncHandler } from '../../utils/errors';

interface ArtisanSummary {
  id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  verification_status: string;
  is_accepting_orders: boolean;
}

export const getAuthMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const artisanProfile = await withAuthenticatedUser(req.user.id, async (client) => {
    const result = await client.query<ArtisanSummary>(
      `SELECT id, business_name, slug, craft_specialty, verification_status, is_accepting_orders
       FROM public.artisan_profiles
       WHERE user_id = $1`,
      [req.user!.id]
    );
    return result.rows[0] ?? null;
  });

  res.status(200).json({
    data: {
      user: req.user,
      artisan_profile: artisanProfile,
    },
  });
});
