import crypto from 'crypto';

import { PoolClient } from 'pg';
import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  CreateProductInput,
  UpdateProductInput,
  slugifyProductName,
} from './artisanProducts.schemas';

export interface ArtisanProductVariant {
  id: string;
  title: string;
  price_etb: number;
  stock_quantity: number;
  is_default: boolean;
  is_available: boolean;
}

export interface ArtisanProductRecord {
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
  default_variant: ArtisanProductVariant | null;
}

const PRODUCT_COLUMNS = `p.id, p.artisan_profile_id, p.category_id, p.name, p.slug, p.description, p.base_price_etb, p.materials, p.craftsmanship, p.origin_region, p.specifications, p.is_handmade, p.status, p.rejection_reason, p.published_at, p.created_at, p.updated_at`;

async function getApprovedArtisanProfileId(
  client: PoolClient,
  userId: string
): Promise<string> {
  const userRes = await client.query<{ role: string; account_status: string }>(
    `SELECT role, account_status FROM public.users WHERE id = $1 FOR UPDATE`,
    [userId]
  );
  const user = userRes.rows[0];
  if (!user) {
    throw new AppError(401, 'USER_NOT_FOUND', 'Authenticated user profile does not exist.');
  }
  if (user.account_status !== 'active') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Artisan account is not active.');
  }
  if (user.role !== 'artisan' && user.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN_ROLE', 'Artisan role is required.');
  }

  const result = await client.query<{
    id: string;
    verification_status: string;
  }>(
    `SELECT id, verification_status
     FROM public.artisan_profiles
     WHERE user_id = $1
     FOR UPDATE`,
    [userId]
  );

  const profile = result.rows[0];
  if (!profile) {
    throw new AppError(404, 'ARTISAN_PROFILE_NOT_FOUND', 'Artisan profile not found.');
  }
  if (profile.verification_status !== 'approved') {
    throw new AppError(403, 'ARTISAN_NOT_APPROVED', 'Artisan profile is not approved.');
  }
  return profile.id;
}

async function ensureActiveCategory(client: PoolClient, categoryId: string): Promise<void> {
  const result = await client.query<{ id: string }>(
    `SELECT id FROM public.categories WHERE id = $1 AND is_active = TRUE`,
    [categoryId]
  );
  if (!result.rows[0]) {
    throw new AppError(400, 'INVALID_CATEGORY', 'Category is not active or does not exist.');
  }
}

async function getProductForOwner(
  client: PoolClient,
  productId: string,
  artisanProfileId: string,
  forUpdate = false
): Promise<ArtisanProductRecord> {
  const lockClause = forUpdate ? 'FOR UPDATE OF p' : '';
  const result = await client.query<any>(
    `SELECT ${PRODUCT_COLUMNS}, c.name AS category_name, c.slug AS category_slug
     FROM public.products p
     JOIN public.categories c ON c.id = p.category_id
     WHERE p.id = $1 AND p.artisan_profile_id = $2
     ${lockClause}`,
    [productId, artisanProfileId]
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
  }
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
    default_variant: null,
  };
}

async function getDefaultVariant(
  client: PoolClient,
  productId: string
): Promise<ArtisanProductVariant | null> {
  const result = await client.query<any>(
    `SELECT id, title, price_etb, stock_quantity, is_default, is_available
     FROM public.product_variants
     WHERE product_id = $1 AND is_default = TRUE
     LIMIT 1`,
    [productId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    price_etb: Number(row.price_etb),
    stock_quantity: row.stock_quantity,
    is_default: row.is_default,
    is_available: row.is_available,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23505';
}

async function resolveUniqueSlug(
  client: PoolClient,
  baseSlug: string,
  excludeProductId?: string,
  allowSuffix = true
): Promise<string> {
  let candidate = baseSlug;
  const maxAttempts = allowSuffix ? 5 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const params: unknown[] = [candidate];
    let sql = `SELECT id FROM public.products WHERE slug = $1`;
    if (excludeProductId) {
      params.push(excludeProductId);
      sql += ` AND id <> $2`;
    }
    const result = await client.query<{ id: string }>(sql, params);
    if (result.rows.length === 0) return candidate;
    if (!allowSuffix) {
      throw new AppError(409, 'SLUG_CONFLICT', 'Product slug is already in use.');
    }
    candidate = `${baseSlug}-${crypto.randomUUID().slice(0, 8)}`;
  }
  throw new AppError(409, 'SLUG_CONFLICT', 'Unable to generate a unique product slug.');
}

export async function listArtisanProducts(
  userId: string,
  page: number,
  limit: number
): Promise<{
  products: ArtisanProductRecord[];
  pagination: { page: number; limit: number; total: number; total_pages: number };
}> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const offset = (page - 1) * limit;

    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM public.products
       WHERE artisan_profile_id = $1`,
      [artisanProfileId]
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes = await client.query<any>(
      `SELECT ${PRODUCT_COLUMNS}, c.name AS category_name, c.slug AS category_slug
       FROM public.products p
       JOIN public.categories c ON c.id = p.category_id
       WHERE p.artisan_profile_id = $1
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT $2 OFFSET $3`,
      [artisanProfileId, limit, offset]
    );

    const products: ArtisanProductRecord[] = [];
    for (const row of rowsRes.rows) {
      products.push({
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
        default_variant: await getDefaultVariant(client, row.id),
      });
    }

    return {
      products,
      pagination: {
        page,
        limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  });
}

export async function createArtisanProduct(
  userId: string,
  input: CreateProductInput
): Promise<ArtisanProductRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    await ensureActiveCategory(client, input.category_id);

    const baseSlug = input.slug ?? slugifyProductName(input.name);
    if (baseSlug.length < 2) {
      throw new AppError(400, 'INVALID_SLUG', 'Product slug must contain at least 2 valid characters.');
    }
    const slug = await resolveUniqueSlug(client, baseSlug, undefined, input.slug === undefined);

    let result: any;
    try {
      result = await client.query<any>(
        `INSERT INTO public.products (
           artisan_profile_id,
           category_id,
           name,
           slug,
           description,
           base_price_etb,
           materials,
           craftsmanship,
           origin_region,
           specifications,
           is_handmade,
           status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb, $11, 'draft')
         RETURNING ${PRODUCT_COLUMNS.replace(/p\./g, '')}`,
      [
        artisanProfileId,
        input.category_id,
        input.name,
        slug,
        input.description,
        input.base_price_etb,
        JSON.stringify(input.materials ?? []),
        input.craftsmanship ?? null,
        input.origin_region,
        JSON.stringify(input.specifications ?? []),
        input.is_handmade,
      ]
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AppError(409, 'SLUG_CONFLICT', 'Product slug is already in use.');
      }
      throw err;
    }

    const row = result.rows[0];
    const defaultVariant = await getDefaultVariant(client, row.id);
    const categoryRes = await client.query<{ name: string; slug: string }>(
      `SELECT name, slug FROM public.categories WHERE id = $1`,
      [row.category_id]
    );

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
        name: categoryRes.rows[0]?.name ?? '',
        slug: categoryRes.rows[0]?.slug ?? '',
      },
      default_variant: defaultVariant,
    };
  });
}

export async function getArtisanProduct(
  userId: string,
  productId: string
): Promise<ArtisanProductRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const row = await getProductForOwner(client, productId, artisanProfileId);
    const defaultVariant = await getDefaultVariant(client, productId);
    return { ...row, default_variant: defaultVariant };
  });
}

export async function updateArtisanProduct(
  userId: string,
  productId: string,
  input: UpdateProductInput
): Promise<ArtisanProductRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const existing = await getProductForOwner(client, productId, artisanProfileId, true);


    if (existing.status !== 'draft' && existing.status !== 'rejected') {
      throw new AppError(
        409,
        'PRODUCT_NOT_EDITABLE',
        'Only draft or rejected products can be edited.'
      );
    }

    if (input.category_id) {
      await ensureActiveCategory(client, input.category_id);
    }

    if (input.slug) {
      await resolveUniqueSlug(client, input.slug, productId, false);
    } else if (input.name && !input.slug) {
      // Keep the existing slug unless the caller explicitly changes it.
    }

    const setClauses: string[] = [];
    const values: unknown[] = [];
    const assign = (column: string, value: unknown) => {
      values.push(value);
      setClauses.push(`${column} = $${values.length}`);
    };

    if (input.category_id !== undefined) assign('category_id', input.category_id);
    if (input.name !== undefined) assign('name', input.name);
    if (input.slug !== undefined) assign('slug', input.slug);
    if (input.description !== undefined) assign('description', input.description);
    if (input.base_price_etb !== undefined) assign('base_price_etb', input.base_price_etb);
    if (input.materials !== undefined) assign('materials', JSON.stringify(input.materials));
    if (input.craftsmanship !== undefined) assign('craftsmanship', input.craftsmanship);
    if (input.origin_region !== undefined) assign('origin_region', input.origin_region);
    if (input.specifications !== undefined)
      assign('specifications', JSON.stringify(input.specifications));
    if (input.is_handmade !== undefined) assign('is_handmade', input.is_handmade);

    if (setClauses.length === 0) {
      throw new AppError(400, 'NO_UPDATABLE_FIELDS', 'No updatable product fields were provided.');
    }

    values.push(productId);
    const idParam = `$${values.length}`;
    values.push(artisanProfileId);
    const ownerParam = `$${values.length}`;

    let result: any;
    try {
      result = await client.query<any>(
        `UPDATE public.products
         SET ${setClauses.join(', ')}
         WHERE id = ${idParam} AND artisan_profile_id = ${ownerParam}
         RETURNING ${PRODUCT_COLUMNS.replace(/p\./g, '')}`,
        values
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AppError(409, 'SLUG_CONFLICT', 'Product slug is already in use.');
      }
      throw err;
    }

    const row = result.rows[0];
    if (!row) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    }

    if (input.base_price_etb !== undefined) {
      await client.query(
        `UPDATE public.product_variants
         SET price_etb = $1
         WHERE product_id = $2 AND is_default = TRUE`,
        [input.base_price_etb, productId]
      );
    }

    const categoryRes = await client.query<{ name: string; slug: string }>(
      `SELECT name, slug FROM public.categories WHERE id = $1`,
      [row.category_id]
    );
    const defaultVariant = await getDefaultVariant(client, row.id);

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
        name: categoryRes.rows[0]?.name ?? '',
        slug: categoryRes.rows[0]?.slug ?? '',
      },
      default_variant: defaultVariant,
    };
  });
}

export async function submitArtisanProduct(
  userId: string,
  productId: string
): Promise<ArtisanProductRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const existing = await getProductForOwner(client, productId, artisanProfileId, true);

    if (existing.status !== 'draft' && existing.status !== 'rejected') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Only draft or rejected products can be submitted for review.'
      );
    }

    if (!existing.name || existing.name.trim().length < 2) {
      throw new AppError(400, 'PRODUCT_INCOMPLETE', 'Product name is required.');
    }
    if (!existing.description || existing.description.trim().length < 1) {
      throw new AppError(400, 'PRODUCT_INCOMPLETE', 'Product description is required.');
    }
    if (!existing.origin_region || existing.origin_region.trim().length < 2) {
      throw new AppError(400, 'PRODUCT_INCOMPLETE', 'Origin region is required.');
    }
    if (existing.base_price_etb < 0) {
      throw new AppError(400, 'PRODUCT_INCOMPLETE', 'Product price is required.');
    }

    await ensureActiveCategory(client, existing.category_id);

    const result = await client.query<any>(
      `UPDATE public.products
       SET status = 'pending', rejection_reason = NULL
       WHERE id = $1 AND artisan_profile_id = $2
       RETURNING ${PRODUCT_COLUMNS.replace(/p\./g, '')}`,
      [productId, artisanProfileId]
    );

    const row = result.rows[0];
    const categoryRes = await client.query<{ name: string; slug: string }>(
      `SELECT name, slug FROM public.categories WHERE id = $1`,
      [row.category_id]
    );
    const defaultVariant = await getDefaultVariant(client, row.id);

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
        name: categoryRes.rows[0]?.name ?? '',
        slug: categoryRes.rows[0]?.slug ?? '',
      },
      default_variant: defaultVariant,
    };
  });
}

export async function archiveArtisanProduct(
  userId: string,
  productId: string
): Promise<ArtisanProductRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const existing = await getProductForOwner(client, productId, artisanProfileId, true);

    if (!['draft', 'rejected', 'published'].includes(existing.status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Only draft, rejected, or published products can be archived.'
      );
    }

    const result = await client.query<any>(
      `UPDATE public.products
       SET status = 'archived'
       WHERE id = $1 AND artisan_profile_id = $2
       RETURNING ${PRODUCT_COLUMNS.replace(/p\./g, '')}`,
      [productId, artisanProfileId]
    );

    const row = result.rows[0];
    const categoryRes = await client.query<{ name: string; slug: string }>(
      `SELECT name, slug FROM public.categories WHERE id = $1`,
      [row.category_id]
    );
    const defaultVariant = await getDefaultVariant(client, row.id);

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
        name: categoryRes.rows[0]?.name ?? '',
        slug: categoryRes.rows[0]?.slug ?? '',
      },
      default_variant: defaultVariant,
    };
  });
}