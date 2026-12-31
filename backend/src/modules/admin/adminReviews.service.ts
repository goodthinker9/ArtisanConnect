import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import { ListAdminReviewsQuery } from './adminReviews.schemas';

export interface AdminReviewRecord {
  id: string;
  product_id: string;
  product_name: string;
  order_item_id: string;
  order_reference: string | null;
  rating: number;
  title: string | null;
  comment: string | null;
  is_visible: boolean;
  reviewer_name: string;
  created_at: string;
  updated_at: string;
}

export interface AdminReviewsListResult {
  reviews: AdminReviewRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface AdminReviewsServiceDeps {
  runAsAuthenticated?: <T>(
    userId: string,
    fn: (client: PoolClient) => Promise<T>
  ) => Promise<T>;
}

function mapAdminReviewRow(row: any): AdminReviewRecord {
  const rawName = typeof row.reviewer_name === 'string' ? row.reviewer_name.trim() : '';
  return {
    id: row.id,
    product_id: row.product_id,
    product_name: row.product_name,
    order_item_id: row.order_item_id,
    order_reference: row.order_reference ?? null,
    rating: Number(row.rating),
    title: row.title ?? null,
    comment: row.comment ?? null,
    is_visible: Boolean(row.is_visible),
    reviewer_name: rawName.length > 0 ? rawName : 'Verified Buyer',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listAdminReviews(
  adminUserId: string,
  query: ListAdminReviewsQuery,
  deps?: AdminReviewsServiceDeps
): Promise<AdminReviewsListResult> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(adminUserId, async (client: PoolClient) => {
    const params: unknown[] = [];
    const where: string[] = [];

    if (query.visibility === 'visible') {
      where.push('r.is_visible = TRUE');
    } else if (query.visibility === 'hidden') {
      where.push('r.is_visible = FALSE');
    }

    if (query.rating !== undefined) {
      params.push(query.rating);
      where.push(`r.rating = $${params.length}`);
    }

    if (query.product_id) {
      params.push(query.product_id);
      where.push(`r.product_id = $${params.length}`);
    }

    if (query.search && query.search.trim().length > 0) {
      params.push(`%${query.search.trim()}%`);
      const p = `$${params.length}`;
      where.push(
        `(COALESCE(r.title, '') ILIKE ${p} OR COALESCE(r.comment, '') ILIKE ${p} OR p.name ILIKE ${p} OR COALESCE(u.full_name, '') ILIKE ${p})`
      );
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM public.reviews r
       JOIN public.products p ON p.id = r.product_id
       LEFT JOIN public.users u ON u.id = r.customer_id
       ${whereSql}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listParams = [...params, query.limit, offset];
    const limitParam = `$${listParams.length - 1}`;
    const offsetParam = `$${listParams.length}`;

    const rowsRes = await client.query(
      `SELECT
         r.id,
         r.product_id,
         p.name AS product_name,
         r.order_item_id,
         o.order_reference,
         r.rating,
         r.title,
         r.comment,
         r.is_visible,
         u.full_name AS reviewer_name,
         r.created_at,
         r.updated_at
       FROM public.reviews r
       JOIN public.products p ON p.id = r.product_id
       LEFT JOIN public.order_items oi ON oi.id = r.order_item_id
       LEFT JOIN public.orders o ON o.id = oi.order_id
       LEFT JOIN public.users u ON u.id = r.customer_id
       ${whereSql}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      listParams
    );

    return {
      reviews: rowsRes.rows.map(mapAdminReviewRow),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  });
}

export async function updateAdminReviewVisibility(
  adminUserId: string,
  reviewId: string,
  isVisible: boolean,
  deps?: AdminReviewsServiceDeps
): Promise<AdminReviewRecord> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(adminUserId, async (client: PoolClient) => {
    const updateRes = await client.query(
      `UPDATE public.reviews
       SET is_visible = $1
       WHERE id = $2
       RETURNING id`,
      [isVisible, reviewId]
    );

    if (!updateRes.rows[0]) {
      throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found.');
    }

    const rowRes = await client.query(
      `SELECT
         r.id,
         r.product_id,
         p.name AS product_name,
         r.order_item_id,
         o.order_reference,
         r.rating,
         r.title,
         r.comment,
         r.is_visible,
         u.full_name AS reviewer_name,
         r.created_at,
         r.updated_at
       FROM public.reviews r
       JOIN public.products p ON p.id = r.product_id
       LEFT JOIN public.order_items oi ON oi.id = r.order_item_id
       LEFT JOIN public.orders o ON o.id = oi.order_id
       LEFT JOIN public.users u ON u.id = r.customer_id
       WHERE r.id = $1`,
      [reviewId]
    );

    const updated = rowRes.rows[0];
    if (!updated) {
      throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found.');
    }
    return mapAdminReviewRow(updated);
  });
}
