import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import {
  AdminProductsQuery,
  ApproveProductInput,
  RejectProductInput,
} from './productModeration.schemas';

export interface ProductModerationImage {
  id: string;
  image_url: string;
  alt_text: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  display_order: number;
  is_primary: boolean;
  created_at: string;
}

export interface ProductModerationOptionValue {
  id: string;
  option_id: string;
  value: string;
  display_order: number;
  created_at: string;
}

export interface ProductModerationOption {
  id: string;
  product_id: string;
  name: string;
  is_required: boolean;
  display_order: number;
  created_at: string;
  values: ProductModerationOptionValue[];
}

export interface ProductModerationVariant {
  id: string;
  title: string;
  price_etb: number;
  stock_quantity: number;
  is_default: boolean;
  is_available: boolean;
}

export interface ProductModerationHistory {
  id: string;
  product_id: string;
  reviewer_id: string;
  previous_status: string;
  decision: string;
  review_notes: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface AdminProductOwner {
  id: string;
  full_name: string;
  email: string;
  role: string;
  account_status: string;
}

export interface AdminProductArtisan {
  id: string;
  user_id: string;
  business_name: string;
  slug: string;
  verification_status: string;
  owner: AdminProductOwner;
}

export interface AdminProductRecord {
  id: string;
  artisan_profile_id: string;
  category_id: string;
  name: string;
  slug: string;
  description: string;
  base_price_etb: number;
  materials: unknown[];
  craftsmanship: string | null;
  origin_region: string;
  specifications: unknown[];
  is_handmade: boolean;
  status: string;
  rejection_reason: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  artisan: AdminProductArtisan;
  default_variant: ProductModerationVariant | null;
  images: ProductModerationImage[];
  options: ProductModerationOption[];
  variants: ProductModerationVariant[];
  moderation_history: ProductModerationHistory[];
}

export interface PaginatedAdminProductsResult {
  products: AdminProductRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

const PRODUCT_COLUMNS = `p.id, p.artisan_profile_id, p.category_id, p.name, p.slug, p.description, p.base_price_etb, p.materials, p.craftsmanship, p.origin_region, p.specifications, p.is_handmade, p.status, p.rejection_reason, p.published_at, p.created_at, p.updated_at`;

function logDbError(err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string; message?: string };
  console.error('Database error during product moderation operation:', {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
}

function assertTransition(current: string, allowed: string[], action: string): void {
  if (!allowed.includes(current)) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot ${action} a product with status '${current}'.`
    );
  }
}

async function loadProductForModeration(
  client: PoolClient,
  productId: string,
  forUpdate: boolean
): Promise<{
  id: string;
  artisan_profile_id: string;
  status: string;
  artisan_user_id: string;
  account_status: string;
  role: string;
  verification_status: string;
} | null> {
  const lockClause = forUpdate ? 'FOR UPDATE OF p' : '';
  const result = await client.query<any>(
    `SELECT p.id, p.artisan_profile_id, p.status,
            ap.user_id AS artisan_user_id, u.account_status, u.role, ap.verification_status
     FROM public.products p
     JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
     JOIN public.users u ON u.id = ap.user_id
     WHERE p.id = $1
     ${lockClause}`,
    [productId]
  );
  return result.rows[0] ?? null;
}

async function loadArtisanProfileForUpdate(
  client: PoolClient,
  artisanProfileId: string
): Promise<void> {
  await client.query(
    `SELECT id FROM public.artisan_profiles WHERE id = $1 FOR UPDATE`,
    [artisanProfileId]
  );
  await client.query(
    `SELECT id FROM public.users WHERE id = (SELECT user_id FROM public.artisan_profiles WHERE id = $1) FOR UPDATE`,
    [artisanProfileId]
  );
}

async function getVariantsByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<{
  variantsByProduct: Map<string, ProductModerationVariant[]>;
  defaultVariantByProduct: Map<string, ProductModerationVariant>;
}> {
  const variantsByProduct = new Map<string, ProductModerationVariant[]>();
  const defaultVariantByProduct = new Map<string, ProductModerationVariant>();
  if (productIds.length === 0) {
    return { variantsByProduct, defaultVariantByProduct };
  }

  const result = await client.query<any>(
    `SELECT id, product_id, title, price_etb, stock_quantity, is_default, is_available
     FROM public.product_variants
     WHERE product_id = ANY($1::uuid[])
     ORDER BY is_default DESC, created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of result.rows) {
    const variant: ProductModerationVariant = {
      id: row.id,
      title: row.title,
      price_etb: Number(row.price_etb),
      stock_quantity: row.stock_quantity,
      is_default: row.is_default,
      is_available: row.is_available,
    };
    const list = variantsByProduct.get(row.product_id) ?? [];
    list.push(variant);
    variantsByProduct.set(row.product_id, list);

    if (variant.is_default && !defaultVariantByProduct.has(row.product_id)) {
      defaultVariantByProduct.set(row.product_id, variant);
    }
  }

  return { variantsByProduct, defaultVariantByProduct };
}

async function getImagesByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, ProductModerationImage[]>> {
  const imagesByProduct = new Map<string, ProductModerationImage[]>();
  if (productIds.length === 0) {
    return imagesByProduct;
  }

  const result = await client.query<any>(
    `SELECT id, product_id, storage_bucket, storage_path, alt_text, mime_type, file_size_bytes, display_order, is_primary, created_at
     FROM public.product_images
     WHERE product_id = ANY($1::uuid[])
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of result.rows) {
    const image: ProductModerationImage = {
      id: row.id,
      image_url: `${env.SUPABASE_URL}/storage/v1/object/public/${row.storage_bucket}/${row.storage_path}`,
      alt_text: row.alt_text,
      mime_type: row.mime_type,
      file_size_bytes: row.file_size_bytes === null ? null : Number(row.file_size_bytes),
      display_order: row.display_order,
      is_primary: row.is_primary,
      created_at: row.created_at,
    };
    const list = imagesByProduct.get(row.product_id) ?? [];
    list.push(image);
    imagesByProduct.set(row.product_id, list);
  }

  return imagesByProduct;
}

async function getOptionsByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, ProductModerationOption[]>> {
  const optionsByProduct = new Map<string, ProductModerationOption[]>();
  if (productIds.length === 0) {
    return optionsByProduct;
  }

  const optionsRes = await client.query<any>(
    `SELECT id, product_id, name, is_required, display_order, created_at
     FROM public.product_options
     WHERE product_id = ANY($1::uuid[])
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [productIds]
  );
  if (optionsRes.rows.length === 0) {
    return optionsByProduct;
  }

  const optionIds = optionsRes.rows.map((row: any) => row.id);
  const valuesRes = await client.query<any>(
    `SELECT id, option_id, value, display_order, created_at
     FROM public.product_option_values
     WHERE option_id = ANY($1::uuid[])
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [optionIds]
  );

  const valuesByOption = new Map<string, ProductModerationOptionValue[]>();
  for (const row of valuesRes.rows) {
    const value: ProductModerationOptionValue = {
      id: row.id,
      option_id: row.option_id,
      value: row.value,
      display_order: row.display_order,
      created_at: row.created_at,
    };
    const list = valuesByOption.get(row.option_id) ?? [];
    list.push(value);
    valuesByOption.set(row.option_id, list);
  }

  for (const row of optionsRes.rows) {
    const option: ProductModerationOption = {
      id: row.id,
      product_id: row.product_id,
      name: row.name,
      is_required: row.is_required,
      display_order: row.display_order,
      created_at: row.created_at,
      values: valuesByOption.get(row.id) ?? [],
    };
    const list = optionsByProduct.get(row.product_id) ?? [];
    list.push(option);
    optionsByProduct.set(row.product_id, list);
  }

  return optionsByProduct;
}

async function getModerationHistoryByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, ProductModerationHistory[]>> {
  const historyByProduct = new Map<string, ProductModerationHistory[]>();
  if (productIds.length === 0) {
    return historyByProduct;
  }

  const result = await client.query<any>(
    `SELECT id, product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason, created_at
     FROM public.product_moderation_reviews
     WHERE product_id = ANY($1::uuid[])
     ORDER BY created_at DESC, id DESC`,
    [productIds]
  );

  for (const row of result.rows) {
    const entry: ProductModerationHistory = {
      id: row.id,
      product_id: row.product_id,
      reviewer_id: row.reviewer_id,
      previous_status: row.previous_status,
      decision: row.decision,
      review_notes: row.review_notes,
      rejection_reason: row.rejection_reason,
      created_at: row.created_at,
    };
    const list = historyByProduct.get(row.product_id) ?? [];
    list.push(entry);
    historyByProduct.set(row.product_id, list);
  }

  return historyByProduct;
}

async function getAdminProductByIdInternal(
  client: PoolClient,
  productId: string
): Promise<AdminProductRecord> {
  const result = await client.query<any>(
    `SELECT ${PRODUCT_COLUMNS},
            c.name AS category_name, c.slug AS category_slug,
            ap.id AS artisan_id, ap.user_id AS artisan_user_id,
            ap.business_name AS artisan_business_name, ap.slug AS artisan_slug,
            ap.verification_status AS artisan_verification_status,
            u.id AS owner_id, u.full_name AS owner_full_name,
            u.email AS owner_email, u.role AS owner_role,
            u.account_status AS owner_account_status
     FROM public.products p
     JOIN public.categories c ON c.id = p.category_id
     JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
     JOIN public.users u ON u.id = ap.user_id
     WHERE p.id = $1`,
    [productId]
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
  }

  // Execute child queries sequentially because pg PoolClient executes one query per connection.
  const { variantsByProduct, defaultVariantByProduct } = await getVariantsByProductIds(
    client,
    [productId]
  );
  const imagesByProduct = await getImagesByProductIds(client, [productId]);
  const optionsByProduct = await getOptionsByProductIds(client, [productId]);
  const historyByProduct = await getModerationHistoryByProductIds(client, [productId]);

  return {
    id: row.id,
    artisan_profile_id: row.artisan_profile_id,
    category_id: row.category_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    base_price_etb: Number(row.base_price_etb),
    materials: row.materials ?? [],
    craftsmanship: row.craftsmanship,
    origin_region: row.origin_region,
    specifications: row.specifications ?? [],
    is_handmade: row.is_handmade,
    status: row.status,
    rejection_reason: row.rejection_reason,
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    category: {
      id: row.category_id,
      name: row.category_name,
      slug: row.category_slug,
    },
    artisan: {
      id: row.artisan_id,
      user_id: row.artisan_user_id,
      business_name: row.artisan_business_name,
      slug: row.artisan_slug,
      verification_status: row.artisan_verification_status,
      owner: {
        id: row.owner_id,
        full_name: row.owner_full_name,
        email: row.owner_email,
        role: row.owner_role,
        account_status: row.owner_account_status,
      },
    },
    default_variant: defaultVariantByProduct.get(productId) ?? null,
    images: imagesByProduct.get(productId) ?? [],
    options: optionsByProduct.get(productId) ?? [],
    variants: variantsByProduct.get(productId) ?? [],
    moderation_history: historyByProduct.get(productId) ?? [],
  };
}

export async function listAdminProducts(
  adminUserId: string,
  query: AdminProductsQuery
): Promise<PaginatedAdminProductsResult> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const params: unknown[] = [];
      const where: string[] = [];

      if (query.status) {
        params.push(query.status);
        where.push(`p.status = $${params.length}`);
      }

      if (query.artisan_profile_id) {
        params.push(query.artisan_profile_id);
        where.push(`p.artisan_profile_id = $${params.length}`);
      }

      if (query.category_id) {
        params.push(query.category_id);
        where.push(`p.category_id = $${params.length}`);
      }

      if (query.search) {
        params.push(`%${query.search}%`);
        const p = `$${params.length}`;
        where.push(
          `(p.name ILIKE ${p} OR p.slug ILIKE ${p} OR ap.business_name ILIKE ${p} OR u.full_name ILIKE ${p} OR u.email ILIKE ${p})`
        );
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const offset = (query.page - 1) * query.limit;

      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM public.products p
         JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
         JOIN public.users u ON u.id = ap.user_id
         ${whereSql}`,
        params
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const listParams = [...params, query.limit, offset];
      const limitParam = `$${listParams.length - 1}`;
      const offsetParam = `$${listParams.length}`;

      const rowsRes = await client.query<any>(
        `SELECT ${PRODUCT_COLUMNS},
                c.name AS category_name, c.slug AS category_slug,
                ap.id AS artisan_id, ap.user_id AS artisan_user_id,
                ap.business_name AS artisan_business_name,
                ap.slug AS artisan_slug, ap.verification_status AS artisan_verification_status,
                u.id AS owner_id, u.full_name AS owner_full_name,
                u.email AS owner_email, u.role AS owner_role,
                u.account_status AS owner_account_status
         FROM public.products p
         JOIN public.categories c ON c.id = p.category_id
         JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
         JOIN public.users u ON u.id = ap.user_id
         ${whereSql}
         ORDER BY p.updated_at DESC, p.id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        listParams
      );

      const productIds = rowsRes.rows.map((row: any) => row.id as string);

      // Batch-load all child records sequentially on the single PoolClient.
      const { variantsByProduct, defaultVariantByProduct } = await getVariantsByProductIds(
        client,
        productIds
      );
      const imagesByProduct = await getImagesByProductIds(client, productIds);
      const optionsByProduct = await getOptionsByProductIds(client, productIds);
      const historyByProduct = await getModerationHistoryByProductIds(client, productIds);

      const products: AdminProductRecord[] = rowsRes.rows.map((row: any) => ({
        id: row.id,
        artisan_profile_id: row.artisan_profile_id,
        category_id: row.category_id,
        name: row.name,
        slug: row.slug,
        description: row.description,
        base_price_etb: Number(row.base_price_etb),
        materials: row.materials ?? [],
        craftsmanship: row.craftsmanship,
        origin_region: row.origin_region,
        specifications: row.specifications ?? [],
        is_handmade: row.is_handmade,
        status: row.status,
        rejection_reason: row.rejection_reason,
        published_at: row.published_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
        category: {
          id: row.category_id,
          name: row.category_name,
          slug: row.category_slug,
        },
        artisan: {
          id: row.artisan_id,
          user_id: row.artisan_user_id,
          business_name: row.artisan_business_name,
          slug: row.artisan_slug,
          verification_status: row.artisan_verification_status,
          owner: {
            id: row.owner_id,
            full_name: row.owner_full_name,
            email: row.owner_email,
            role: row.owner_role,
            account_status: row.owner_account_status,
          },
        },
        default_variant: defaultVariantByProduct.get(row.id) ?? null,
        images: imagesByProduct.get(row.id) ?? [],
        options: optionsByProduct.get(row.id) ?? [],
        variants: variantsByProduct.get(row.id) ?? [],
        moderation_history: historyByProduct.get(row.id) ?? [],
      }));

      return {
        products,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to load admin products.');
    }
  });
}

export async function getAdminProduct(
  adminUserId: string,
  productId: string
): Promise<AdminProductRecord> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      return await getAdminProductByIdInternal(client, productId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to load admin product.');
    }
  });
}

async function runProductModerationNotificationSavepoint(
  client: PoolClient,
  productId: string
): Promise<void> {
  const savepointName = 'sp_notify_product_moderation_decision';
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await client.query(
      'SELECT public.notify_product_moderation_decision($1::uuid)',
      [productId]
    );
    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
    await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
    const dbErr = err as { code?: string };
    console.error('Product moderation notification failed (best-effort):', {
      productId,
      function: 'notify_product_moderation_decision',
      code: dbErr?.code ?? null,
    });
  }
}

export async function approveAdminProduct(
  adminUserId: string,
  productId: string,
  input: ApproveProductInput
): Promise<AdminProductRecord> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const product = await loadProductForModeration(client, productId, true);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      }

      await loadArtisanProfileForUpdate(client, product.artisan_profile_id);

      if (product.artisan_user_id === adminUserId) {
        throw new AppError(
          403,
          'SELF_REVIEW_NOT_ALLOWED',
          'An administrator cannot moderate their own product.'
        );
      }

      // Re-read artisan state after locking to avoid stale eligibility data.
      const eligibilityRes = await client.query<any>(
        `SELECT ap.verification_status, u.account_status, u.role
         FROM public.artisan_profiles ap
         JOIN public.users u ON u.id = ap.user_id
         WHERE ap.id = $1`,
        [product.artisan_profile_id]
      );
      const artisan = eligibilityRes.rows[0];
      if (
        !artisan ||
        artisan.verification_status !== 'approved' ||
        artisan.account_status !== 'active' ||
        (artisan.role !== 'artisan' && artisan.role !== 'admin')
      ) {
        throw new AppError(
          409,
          'ARTISAN_NOT_ELIGIBLE',
          'The product owner is not an approved, active artisan.'
        );
      }

      assertTransition(product.status, ['pending'], 'approve');

      const updateRes = await client.query<any>(
        `UPDATE public.products
         SET status = 'published',
             published_at = COALESCE(published_at, timezone('utc', now())),
             rejection_reason = NULL
         WHERE id = $1 AND status = 'pending'
         RETURNING id`,
        [productId]
      );

      if ((updateRes.rowCount ?? 0) !== 1) {
        throw new AppError(
          409,
          'INVALID_STATUS_TRANSITION',
          "Cannot approve a product whose status is no longer 'pending'."
        );
      }

      await client.query(
        `INSERT INTO public.product_moderation_reviews (
           product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason
         )
         VALUES ($1, $2, $3, 'approved', $4, NULL)`,
        [productId, adminUserId, product.status, input.review_notes ?? null]
      );

      await runProductModerationNotificationSavepoint(client, productId);

      return await getAdminProductByIdInternal(client, productId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const dbErr = err as { message?: string };
      if (dbErr?.message?.includes('Only approved artisans can publish products')) {
        throw new AppError(
          409,
          'ARTISAN_NOT_ELIGIBLE',
          'The product owner is not an approved, active artisan.'
        );
      }
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to approve product.');
    }
  });
}

export async function rejectAdminProduct(
  adminUserId: string,
  productId: string,
  input: RejectProductInput
): Promise<AdminProductRecord> {
  return withAuthenticatedUser(adminUserId, async (client) => {
    try {
      const product = await loadProductForModeration(client, productId, true);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      }

      await loadArtisanProfileForUpdate(client, product.artisan_profile_id);

      if (product.artisan_user_id === adminUserId) {
        throw new AppError(
          403,
          'SELF_REVIEW_NOT_ALLOWED',
          'An administrator cannot moderate their own product.'
        );
      }

      assertTransition(product.status, ['pending'], 'reject');

      const updateRes = await client.query<any>(
        `UPDATE public.products
         SET status = 'rejected',
             rejection_reason = $2
         WHERE id = $1 AND status = 'pending'
         RETURNING id`,
        [productId, input.rejection_reason]
      );

      if ((updateRes.rowCount ?? 0) !== 1) {
        throw new AppError(
          409,
          'INVALID_STATUS_TRANSITION',
          "Cannot reject a product whose status is no longer 'pending'."
        );
      }

      await client.query(
        `INSERT INTO public.product_moderation_reviews (
           product_id, reviewer_id, previous_status, decision, review_notes, rejection_reason
         )
         VALUES ($1, $2, $3, 'rejected', $4, $5)`,
        [
          productId,
          adminUserId,
          product.status,
          input.review_notes ?? null,
          input.rejection_reason,
        ]
      );

      await runProductModerationNotificationSavepoint(client, productId);

      return await getAdminProductByIdInternal(client, productId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError(err);
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to reject product.');
    }
  });
}