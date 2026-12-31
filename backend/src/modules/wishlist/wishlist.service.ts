import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';

export interface WishlistItemRecord {
  product_id: string;
  name: string;
  artisan_name: string;
  price_etb: number;
  image_url: string | null;
  image_alt: string | null;
  in_stock: boolean;
  saved_at: string;
}

export interface WishlistResult {
  items: WishlistItemRecord[];
  unavailable_product_ids: string[];
  product_ids: string[];
}

export interface AddWishlistItemResult {
  product_id: string;
  added: boolean;
}

export interface RemoveWishlistItemResult {
  removed_product_id: string;
  removed: boolean;
}

export interface WishlistServiceDeps {
  runAsAuthenticated?: <T>(
    userId: string,
    fn: (client: PoolClient) => Promise<T>
  ) => Promise<T>;
}

function getStoragePublicBaseUrl(): string {
  return `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public`;
}

export async function listWishlist(
  userId: string,
  deps?: WishlistServiceDeps
): Promise<WishlistResult> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;
  const storageBase = getStoragePublicBaseUrl();

  return runAuth(userId, async (client: PoolClient) => {
    const res = await client.query<{
      wishlist_product_id: string;
      saved_at: string;
      product_id: string | null;
      product_name: string | null;
      base_price_etb: string | number | null;
      product_status: string | null;
      artisan_name: string | null;
      artisan_verification_status: string | null;
      artisan_is_public_eligible: boolean | null;
      category_is_active: boolean | null;
      variant_price_etb: string | number | null;
      in_stock: boolean | null;
      image_storage_bucket: string | null;
      image_storage_path: string | null;
      image_alt_text: string | null;
    }>(
      `SELECT wi.product_id AS wishlist_product_id,
              wi.created_at AS saved_at,
              p.id AS product_id,
              p.name AS product_name,
              p.base_price_etb,
              p.status AS product_status,
              ap.business_name AS artisan_name,
              ap.verification_status AS artisan_verification_status,
              CASE
                WHEN p.id IS NULL THEN FALSE
                ELSE public.is_public_eligible_artisan(p.artisan_profile_id)
              END AS artisan_is_public_eligible,
              c.is_active AS category_is_active,
              dv.price_etb AS variant_price_etb,
              COALESCE(st.in_stock, FALSE) AS in_stock,
              img.storage_bucket AS image_storage_bucket,
              img.storage_path AS image_storage_path,
              img.alt_text AS image_alt_text
       FROM public.wishlist_items wi
       LEFT JOIN public.products p
         ON p.id = wi.product_id
       LEFT JOIN public.artisan_profiles ap
         ON ap.id = p.artisan_profile_id
       LEFT JOIN public.categories c
         ON c.id = p.category_id
       LEFT JOIN LATERAL (
         SELECT pv.price_etb
         FROM public.product_variants pv
         WHERE pv.product_id = p.id
         ORDER BY pv.is_default DESC, pv.created_at ASC, pv.id ASC
         LIMIT 1
       ) dv ON TRUE
       LEFT JOIN LATERAL (
         SELECT EXISTS (
           SELECT 1
           FROM public.product_variants pv
           WHERE pv.product_id = p.id
             AND pv.is_available = TRUE
             AND pv.stock_quantity > 0
         ) AS in_stock
       ) st ON TRUE
       LEFT JOIN LATERAL (
         SELECT pi.storage_bucket, pi.storage_path, pi.alt_text
         FROM public.product_images pi
         WHERE pi.product_id = p.id
         ORDER BY pi.is_primary DESC, pi.display_order ASC, pi.id ASC
         LIMIT 1
       ) img ON TRUE
       WHERE wi.user_id = $1
       ORDER BY wi.created_at DESC, wi.id DESC`,
      [userId]
    );

    const items: WishlistItemRecord[] = [];
    const unavailable_product_ids: string[] = [];
    const product_ids: string[] = [];

    for (const row of res.rows) {
      product_ids.push(row.wishlist_product_id);
      const isPubliclyAvailable =
        row.product_id !== null &&
        row.product_status === 'published' &&
        row.artisan_verification_status === 'approved' &&
        row.artisan_is_public_eligible === true &&
        row.category_is_active === true;

      if (!isPubliclyAvailable) {
        unavailable_product_ids.push(row.wishlist_product_id);
        continue;
      }

      const imageUrl =
        row.image_storage_bucket && row.image_storage_path
          ? `${storageBase}/${row.image_storage_bucket}/${row.image_storage_path.replace(/^\/+/, '')}`
          : null;

      items.push({
        product_id: row.wishlist_product_id,
        name: row.product_name ?? '',
        artisan_name: row.artisan_name ?? '',
        price_etb:
          row.variant_price_etb !== null
            ? Number(row.variant_price_etb)
            : Number(row.base_price_etb ?? 0),
        image_url: imageUrl,
        image_alt: row.image_alt_text ?? row.product_name ?? null,
        in_stock: Boolean(row.in_stock),
        saved_at: row.saved_at,
      });
    }

    return {
      items,
      unavailable_product_ids,
      product_ids,
    };
  });
}

export async function addWishlistItem(
  userId: string,
  productId: string,
  deps?: WishlistServiceDeps
): Promise<AddWishlistItemResult> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(userId, async (client: PoolClient) => {
    const productRes = await client.query<{ id: string }>(
      `SELECT p.id
       FROM public.products p
       JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
       JOIN public.categories c ON c.id = p.category_id
       WHERE p.id = $1
         AND p.status = 'published'
         AND ap.verification_status = 'approved'
         AND public.is_public_eligible_artisan(p.artisan_profile_id) = TRUE
         AND c.is_active = TRUE`,
      [productId]
    );

    if (!productRes.rows[0]) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    }

    const insertRes = await client.query<{ product_id: string }>(
      `INSERT INTO public.wishlist_items (user_id, product_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, product_id) DO NOTHING
       RETURNING product_id`,
      [userId, productId]
    );

    return {
      product_id: productId,
      added: (insertRes.rowCount ?? insertRes.rows.length) > 0,
    };
  });
}

export async function removeWishlistItem(
  userId: string,
  productId: string,
  deps?: WishlistServiceDeps
): Promise<RemoveWishlistItemResult> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(userId, async (client: PoolClient) => {
    const deleteRes = await client.query<{ product_id: string }>(
      `DELETE FROM public.wishlist_items
       WHERE user_id = $1 AND product_id = $2
       RETURNING product_id`,
      [userId, productId]
    );

    return {
      removed_product_id: productId,
      removed: (deleteRes.rowCount ?? deleteRes.rows.length) > 0,
    };
  });
}
