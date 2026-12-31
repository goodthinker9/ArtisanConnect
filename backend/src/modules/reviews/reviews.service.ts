import { PoolClient } from 'pg';

import { withAnonymousUser, withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  CreateReviewInput,
  ListProductReviewsQuery,
  UpdateReviewInput,
} from './reviews.schemas';

export interface PublicReviewRecord {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  reviewer_name: string;
  is_verified_purchase: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerReviewRecord {
  id: string;
  order_item_id: string;
  product_id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  is_visible: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductReviewsResult {
  reviews: PublicReviewRecord[];
  summary: {
    average_rating: number;
    review_count: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface ReviewsServiceDeps {
  runAsAnonymous?: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
  runAsAuthenticated?: <T>(
    userId: string,
    fn: (client: PoolClient) => Promise<T>
  ) => Promise<T>;
}

const PUBLIC_REVIEW_COLUMNS = `id, rating, title, comment, created_at, updated_at`;
const CUSTOMER_REVIEW_COLUMNS = `id, order_item_id, product_id, rating, title, comment, is_visible, created_at, updated_at`;

function mapPublicRow(row: any): PublicReviewRecord {
  return {
    id: row.id,
    rating: Number(row.rating),
    title: row.title ?? null,
    comment: row.comment ?? null,
    // Keep public reviews free of user PII; anon role has no SELECT grant on public.users.
    reviewer_name: 'Verified Buyer',
    is_verified_purchase: true,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapCustomerRow(row: any): CustomerReviewRecord {
  return {
    id: row.id,
    order_item_id: row.order_item_id,
    product_id: row.product_id,
    rating: Number(row.rating),
    title: row.title ?? null,
    comment: row.comment ?? null,
    is_visible: Boolean(row.is_visible),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function getPgErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export async function listPublicProductReviews(
  productId: string,
  query: ListProductReviewsQuery,
  deps?: ReviewsServiceDeps
): Promise<ProductReviewsResult> {
  const runAnon = deps?.runAsAnonymous ?? withAnonymousUser;

  return runAnon(async (client: PoolClient) => {
    // Public catalog rule: product must exist, be published, and be visible under anon RLS.
    const productRes = await client.query<{ id: string }>(
      `SELECT id
       FROM public.products
       WHERE id = $1 AND status = 'published'`,
      [productId]
    );
    if (!productRes.rows[0]) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    }

    const summaryRes = await client.query<{
      review_count: string;
      average_rating: string | null;
    }>(
      `SELECT
         COUNT(*)::text AS review_count,
         ROUND(AVG(rating)::numeric, 2)::text AS average_rating
       FROM public.reviews
       WHERE product_id = $1 AND is_visible = TRUE`,
      [productId]
    );

    const reviewCount = Number(summaryRes.rows[0]?.review_count ?? 0);
    const averageRating =
      reviewCount === 0 ? 0 : Number(summaryRes.rows[0]?.average_rating ?? 0);

    const offset = (query.page - 1) * query.limit;
    const rowsRes = await client.query(
      `SELECT ${PUBLIC_REVIEW_COLUMNS}
       FROM public.reviews
       WHERE product_id = $1 AND is_visible = TRUE
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [productId, query.limit, offset]
    );

    return {
      reviews: rowsRes.rows.map(mapPublicRow),
      summary: {
        average_rating: averageRating,
        review_count: reviewCount,
      },
      pagination: {
        page: query.page,
        limit: query.limit,
        total: reviewCount,
        total_pages: reviewCount === 0 ? 0 : Math.ceil(reviewCount / query.limit),
      },
    };
  });
}

export async function createCustomerReview(
  customerId: string,
  input: CreateReviewInput,
  deps?: ReviewsServiceDeps
): Promise<CustomerReviewRecord> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(customerId, async (client: PoolClient) => {
    // Derive product_id and ownership server-side from actual order_items + orders rows.
    const itemRes = await client.query<{
      product_id: string;
      order_customer_id: string;
      order_status: string;
    }>(
      `SELECT
         oi.product_id,
         o.customer_id AS order_customer_id,
         o.order_status
       FROM public.order_items oi
       JOIN public.orders o ON o.id = oi.order_id
       WHERE oi.id = $1`,
      [input.order_item_id]
    );

    const item = itemRes.rows[0];
    if (!item || item.order_customer_id !== customerId) {
      throw new AppError(404, 'ORDER_ITEM_NOT_FOUND', 'Order item not found.');
    }

    if (item.order_status !== 'delivered') {
      throw new AppError(
        400,
        'ORDER_NOT_DELIVERED',
        'Reviews can only be submitted after the order has been delivered.'
      );
    }

    try {
      const insertRes = await client.query(
        `INSERT INTO public.reviews (
           order_item_id,
           product_id,
           customer_id,
           rating,
           title,
           comment
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${CUSTOMER_REVIEW_COLUMNS}`,
        [
          input.order_item_id,
          item.product_id,
          customerId,
          input.rating,
          input.title ?? null,
          input.comment ?? null,
        ]
      );
      return mapCustomerRow(insertRes.rows[0]);
    } catch (error) {
      if (getPgErrorCode(error) === '23505') {
        throw new AppError(
          409,
          'REVIEW_ALREADY_EXISTS',
          'A review has already been submitted for this order item.'
        );
      }
      throw error;
    }
  });
}

export async function updateCustomerReview(
  customerId: string,
  reviewId: string,
  input: UpdateReviewInput,
  deps?: ReviewsServiceDeps
): Promise<CustomerReviewRecord> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(customerId, async (client: PoolClient) => {
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.rating !== undefined) {
      params.push(input.rating);
      sets.push(`rating = $${params.length}`);
    }
    if (input.title !== undefined) {
      params.push(input.title);
      sets.push(`title = $${params.length}`);
    }
    if (input.comment !== undefined) {
      params.push(input.comment);
      sets.push(`comment = $${params.length}`);
    }

    if (sets.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'At least one editable field is required.'
      );
    }

    params.push(reviewId, customerId);
    const idParam = `$${params.length - 1}`;
    const ownerParam = `$${params.length}`;

    const updateRes = await client.query(
      `UPDATE public.reviews
       SET ${sets.join(', ')}
       WHERE id = ${idParam} AND customer_id = ${ownerParam}
       RETURNING ${CUSTOMER_REVIEW_COLUMNS}`,
      params
    );

    const updated = updateRes.rows[0];
    if (!updated) {
      throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found.');
    }
    return mapCustomerRow(updated);
  });
}

export async function deleteCustomerReview(
  customerId: string,
  reviewId: string,
  deps?: ReviewsServiceDeps
): Promise<{ deleted_review_id: string }> {
  const runAuth = deps?.runAsAuthenticated ?? withAuthenticatedUser;

  return runAuth(customerId, async (client: PoolClient) => {
    const deleteRes = await client.query<{ id: string }>(
      `DELETE FROM public.reviews
       WHERE id = $1 AND customer_id = $2
       RETURNING id`,
      [reviewId, customerId]
    );

    const deleted = deleteRes.rows[0];
    if (!deleted) {
      throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found.');
    }
    return { deleted_review_id: deleted.id };
  });
}
