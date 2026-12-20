import crypto from 'crypto';

import { PoolClient } from 'pg';
import { withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  buildPublicStorageObjectUrl,
  deleteObjectFromStorage,
  detectFileMimeType,
  sanitizeUploadFileName,
  uploadObjectToStorage,
} from '../../utils/storageUploads';
import {
  CreateProductInput,
  UpdateProductInput,
  UpdateProductStockInput,
  UploadProductImageMetadataInput,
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

export interface ArtisanProductImage {
  id: string;
  image_url: string;
  alt_text: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  display_order: number;
  is_primary: boolean;
  created_at: string;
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
  images: ArtisanProductImage[];
}

const PRODUCT_COLUMNS = `p.id, p.artisan_profile_id, p.category_id, p.name, p.slug, p.description, p.base_price_etb, p.materials, p.craftsmanship, p.origin_region, p.specifications, p.is_handmade, p.status, p.rejection_reason, p.published_at, p.created_at, p.updated_at`;
const PRODUCT_IMAGE_COLUMNS = `id, product_id, storage_bucket, storage_path, alt_text, mime_type, file_size_bytes, display_order, is_primary, created_at`;

const PRODUCT_IMAGES_BUCKET = 'product-images';
const MAX_PRODUCT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_PRODUCT_IMAGES_PER_PRODUCT = 8;
const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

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
    images: [],
  };
}

function mapProductImageRow(row: {
  id: string;
  storage_bucket: string;
  storage_path: string;
  alt_text: string;
  mime_type: string | null;
  file_size_bytes: string | number | null;
  display_order: number;
  is_primary: boolean;
  created_at: string;
}): ArtisanProductImage {
  return {
    id: row.id,
    image_url: buildPublicStorageObjectUrl(row.storage_bucket, row.storage_path),
    alt_text: row.alt_text,
    mime_type: row.mime_type,
    file_size_bytes: row.file_size_bytes === null ? null : Number(row.file_size_bytes),
    display_order: row.display_order,
    is_primary: row.is_primary,
    created_at: row.created_at,
  };
}

async function getDefaultVariantsByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, ArtisanProductVariant>> {
  const byProduct = new Map<string, ArtisanProductVariant>();
  if (productIds.length === 0) return byProduct;

  const result = await client.query<any>(
    `SELECT id, product_id, title, price_etb, stock_quantity, is_default, is_available
     FROM public.product_variants
     WHERE product_id = ANY($1::uuid[]) AND is_default = TRUE
     ORDER BY created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of result.rows) {
    if (!byProduct.has(row.product_id)) {
      byProduct.set(row.product_id, {
        id: row.id,
        title: row.title,
        price_etb: Number(row.price_etb),
        stock_quantity: row.stock_quantity,
        is_default: row.is_default,
        is_available: row.is_available,
      });
    }
  }
  return byProduct;
}

async function getProductImagesByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, ArtisanProductImage[]>> {
  const byProduct = new Map<string, ArtisanProductImage[]>();
  if (productIds.length === 0) return byProduct;

  const result = await client.query<any>(
    `SELECT ${PRODUCT_IMAGE_COLUMNS}
     FROM public.product_images
     WHERE product_id = ANY($1::uuid[])
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of result.rows) {
    const list = byProduct.get(row.product_id) ?? [];
    list.push(mapProductImageRow(row));
    byProduct.set(row.product_id, list);
  }
  return byProduct;
}

async function getDefaultVariant(
  client: PoolClient,
  productId: string
): Promise<ArtisanProductVariant | null> {
  const map = await getDefaultVariantsByProductIds(client, [productId]);
  return map.get(productId) ?? null;
}

async function listImagesForProduct(
  client: PoolClient,
  productId: string
): Promise<ArtisanProductImage[]> {
  const map = await getProductImagesByProductIds(client, [productId]);
  return map.get(productId) ?? [];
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

    const productIds = rowsRes.rows.map((row: any) => row.id as string);
    const defaultVariantsByProduct = await getDefaultVariantsByProductIds(client, productIds);
    const imagesByProduct = await getProductImagesByProductIds(client, productIds);

    const products: ArtisanProductRecord[] = rowsRes.rows.map((row: any) => ({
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
      default_variant: defaultVariantsByProduct.get(row.id) ?? null,
      images: imagesByProduct.get(row.id) ?? [],
    }));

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
    if (input.stock_quantity !== undefined) {
      const stockInitRes = await client.query<{ id: string }>(
        `UPDATE public.product_variants
         SET stock_quantity = $1
         WHERE product_id = $2 AND is_default = TRUE
         RETURNING id`,
        [input.stock_quantity, row.id]
      );
      if (stockInitRes.rows.length === 0) {
        throw new AppError(
          500,
          'DEFAULT_VARIANT_MISSING',
          'Default product variant was not created.'
        );
      }
    }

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
      images: [],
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
    const images = await listImagesForProduct(client, productId);
    return { ...row, default_variant: defaultVariant, images };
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

    if (setClauses.length === 0 && input.stock_quantity === undefined) {
      throw new AppError(400, 'NO_UPDATABLE_FIELDS', 'No updatable product fields were provided.');
    }

    let row: any;
    if (setClauses.length > 0) {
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

      row = result.rows[0];
      if (!row) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      }
    } else {
      const touchRes = await client.query<any>(
        `UPDATE public.products
         SET updated_at = timezone('utc', now())
         WHERE id = $1 AND artisan_profile_id = $2
         RETURNING ${PRODUCT_COLUMNS.replace(/p\./g, '')}`,
        [productId, artisanProfileId]
      );
      row = touchRes.rows[0];
      if (!row) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      }
    }

    if (input.base_price_etb !== undefined) {
      await client.query(
        `UPDATE public.product_variants
         SET price_etb = $1
         WHERE product_id = $2 AND is_default = TRUE`,
        [input.base_price_etb, productId]
      );
    }

    if (input.stock_quantity !== undefined) {
      const stockUpdateRes = await client.query<{ id: string }>(
        `UPDATE public.product_variants
         SET stock_quantity = $1
         WHERE product_id = $2 AND is_default = TRUE
         RETURNING id`,
        [input.stock_quantity, productId]
      );
      if (stockUpdateRes.rows.length === 0) {
        throw new AppError(
          409,
          'DEFAULT_VARIANT_MISSING',
          'Default product variant could not be found for this product.'
        );
      }
    }

    const categoryRes = await client.query<{ name: string; slug: string }>(
      `SELECT name, slug FROM public.categories WHERE id = $1`,
      [row.category_id]
    );
    const defaultVariant = await getDefaultVariant(client, row.id);
    const images = await listImagesForProduct(client, row.id);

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
      images,
    };
  });
}

export async function updateArtisanProductStock(
  userId: string,
  productId: string,
  input: UpdateProductStockInput
): Promise<ArtisanProductRecord> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const existing = await getProductForOwner(client, productId, artisanProfileId, true);

    if (!['draft', 'rejected', 'published'].includes(existing.status)) {
      throw new AppError(
        409,
        'PRODUCT_NOT_EDITABLE',
        'Stock cannot be updated while a product is pending moderation review or archived.'
      );
    }

    const variantRes = await client.query<{
      id: string;
      title: string;
      price_etb: string;
      stock_quantity: number;
      is_default: boolean;
      is_available: boolean;
    }>(
      `UPDATE public.product_variants
       SET stock_quantity = $1
       WHERE product_id = $2 AND is_default = TRUE
       RETURNING id, title, price_etb, stock_quantity, is_default, is_available`,
      [input.stock_quantity, productId]
    );

    const updatedVariant = variantRes.rows[0];
    if (!updatedVariant) {
      throw new AppError(
        409,
        'DEFAULT_VARIANT_MISSING',
        'Default product variant could not be found for this product.'
      );
    }

    const images = await listImagesForProduct(client, productId);
    return {
      ...existing,
      default_variant: {
        id: updatedVariant.id,
        title: updatedVariant.title,
        price_etb: Number(updatedVariant.price_etb),
        stock_quantity: updatedVariant.stock_quantity,
        is_default: updatedVariant.is_default,
        is_available: updatedVariant.is_available,
      },
      images,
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

    const imageCountRes = await client.query<{ image_count: number }>(
      `SELECT COUNT(*)::int AS image_count
       FROM public.product_images
       WHERE product_id = $1`,
      [productId]
    );
    if ((imageCountRes.rows[0]?.image_count ?? 0) < 1) {
      throw new AppError(
        400,
        'PRODUCT_IMAGE_REQUIRED',
        'At least one product image must be uploaded before submitting for review.'
      );
    }

    const defaultVariantForSubmit = await getDefaultVariant(client, productId);
    if (!defaultVariantForSubmit || defaultVariantForSubmit.stock_quantity < 1) {
      throw new AppError(
        400,
        'PRODUCT_STOCK_REQUIRED',
        'Add at least 1 unit of stock before submitting this product for review.'
      );
    }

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
    const images = await listImagesForProduct(client, row.id);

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
      images,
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
    const images = await listImagesForProduct(client, row.id);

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
      images,
    };
  });
}

export async function addArtisanProductImage(
  userId: string,
  productId: string,
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  metadata: UploadProductImageMetadataInput
): Promise<{ image: ArtisanProductImage; images: ArtisanProductImage[] }> {
  if (!file || !file.buffer || file.size === 0) {
    throw new AppError(400, 'FILE_REQUIRED', 'An image file is required.');
  }

  if (file.size > MAX_PRODUCT_IMAGE_SIZE_BYTES) {
    throw new AppError(400, 'FILE_TOO_LARGE', 'Product image exceeds the 5 MB size limit.');
  }

  if (!ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(file.mimetype)) {
    throw new AppError(
      400,
      'UNSUPPORTED_MEDIA_TYPE',
      'Only JPEG, PNG, and WebP images are supported.'
    );
  }

  const detectedMime = detectFileMimeType(file.buffer);
  if (!detectedMime || !ALLOWED_PRODUCT_IMAGE_MIME_TYPES.has(detectedMime)) {
    throw new AppError(
      400,
      'UNSUPPORTED_MEDIA_TYPE',
      'Unsupported or unrecognized image content.'
    );
  }

  if (detectedMime !== file.mimetype) {
    throw new AppError(
      400,
      'MIME_TYPE_MISMATCH',
      'Declared MIME type does not match image content.'
    );
  }

  const safeName = sanitizeUploadFileName(file.originalname);
  const objectPath = `${userId}/${productId}/${crypto.randomUUID()}-${safeName}`;
  if (objectPath.includes('..') || objectPath.includes('\\')) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Unsafe storage path.');
  }

  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const product = await getProductForOwner(client, productId, artisanProfileId, true);

    if (product.status !== 'draft' && product.status !== 'rejected') {
      throw new AppError(
        409,
        'PRODUCT_NOT_EDITABLE',
        'Images can only be uploaded for draft or rejected products.'
      );
    }

    const statsRes = await client.query<{
      image_count: number;
      max_display_order: number;
      has_primary: boolean;
    }>(
      `SELECT COUNT(*)::int AS image_count,
              COALESCE(MAX(display_order), -1)::int AS max_display_order,
              COALESCE(BOOL_OR(is_primary), FALSE) AS has_primary
       FROM public.product_images
       WHERE product_id = $1`,
      [productId]
    );
    const stats = statsRes.rows[0];
    if ((stats?.image_count ?? 0) >= MAX_PRODUCT_IMAGES_PER_PRODUCT) {
      throw new AppError(
        409,
        'MAX_PRODUCT_IMAGES_REACHED',
        `A product can have at most ${MAX_PRODUCT_IMAGES_PER_PRODUCT} images.`
      );
    }

    const hasPrimary = Boolean(stats?.has_primary);
    const shouldBePrimary = !hasPrimary || metadata.is_primary === true;
    const displayOrder = (stats?.max_display_order ?? -1) + 1;
    const altText = (metadata.alt_text?.trim() || product.name).slice(0, 200);

    try {
      await uploadObjectToStorage(PRODUCT_IMAGES_BUCKET, objectPath, file.buffer, detectedMime);
    } catch (err) {
      console.error('Product image storage upload failed:', err instanceof Error ? err.message : err);
      throw new AppError(
        502,
        'STORAGE_UPLOAD_FAILED',
        'Failed to upload product image to storage.'
      );
    }

    try {
      if (shouldBePrimary && hasPrimary) {
        await client.query(
          `UPDATE public.product_images
           SET is_primary = FALSE
           WHERE product_id = $1 AND is_primary = TRUE`,
          [productId]
        );
      }

      const insertRes = await client.query<any>(
        `INSERT INTO public.product_images (
           product_id,
           storage_bucket,
           storage_path,
           alt_text,
           mime_type,
           file_size_bytes,
           display_order,
           is_primary
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${PRODUCT_IMAGE_COLUMNS}`,
        [
          productId,
          PRODUCT_IMAGES_BUCKET,
          objectPath,
          altText,
          detectedMime,
          file.size,
          displayOrder,
          shouldBePrimary,
        ]
      );

      const image = mapProductImageRow(insertRes.rows[0]);
      const images = await listImagesForProduct(client, productId);
      return { image, images };
    } catch (err) {
      await deleteObjectFromStorage(
        PRODUCT_IMAGES_BUCKET,
        objectPath,
        'Product image upload rollback cleanup'
      );
      if (err instanceof AppError) throw err;
      const dbErr = err as { code?: string; constraint?: string; message?: string };
      console.error('Database insert failed for product image:', {
        code: dbErr?.code ?? null,
        constraint: dbErr?.constraint ?? null,
        message: dbErr?.message ?? null,
      });
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to save product image metadata.');
    }
  });
}

export async function setPrimaryArtisanProductImage(
  userId: string,
  productId: string,
  imageId: string
): Promise<{ image: ArtisanProductImage; images: ArtisanProductImage[] }> {
  return withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const product = await getProductForOwner(client, productId, artisanProfileId, true);

    if (product.status !== 'draft' && product.status !== 'rejected') {
      throw new AppError(
        409,
        'PRODUCT_NOT_EDITABLE',
        'Primary image can only be changed on draft or rejected products.'
      );
    }

    const targetRes = await client.query<{ id: string }>(
      `SELECT id
       FROM public.product_images
       WHERE id = $1 AND product_id = $2
       FOR UPDATE`,
      [imageId, productId]
    );
    if (!targetRes.rows[0]) {
      throw new AppError(404, 'PRODUCT_IMAGE_NOT_FOUND', 'Product image not found.');
    }

    await client.query(
      `UPDATE public.product_images
       SET is_primary = FALSE
       WHERE product_id = $1 AND is_primary = TRUE`,
      [productId]
    );

    const updatedRes = await client.query<any>(
      `UPDATE public.product_images
       SET is_primary = TRUE
       WHERE id = $1 AND product_id = $2
       RETURNING ${PRODUCT_IMAGE_COLUMNS}`,
      [imageId, productId]
    );

    const image = mapProductImageRow(updatedRes.rows[0]);
    const images = await listImagesForProduct(client, productId);
    return { image, images };
  });
}

export async function deleteArtisanProductImage(
  userId: string,
  productId: string,
  imageId: string
): Promise<{
  deleted_image_id: string;
  promoted_primary_image_id: string | null;
  images: ArtisanProductImage[];
}> {
  const txResult = await withAuthenticatedUser(userId, async (client) => {
    const artisanProfileId = await getApprovedArtisanProfileId(client, userId);
    const product = await getProductForOwner(client, productId, artisanProfileId, true);

    if (product.status !== 'draft' && product.status !== 'rejected') {
      throw new AppError(
        409,
        'PRODUCT_NOT_EDITABLE',
        'Images can only be deleted from draft or rejected products.'
      );
    }

    const targetRes = await client.query<{
      id: string;
      storage_bucket: string;
      storage_path: string;
      is_primary: boolean;
    }>(
      `SELECT id, storage_bucket, storage_path, is_primary
       FROM public.product_images
       WHERE id = $1 AND product_id = $2
       FOR UPDATE`,
      [imageId, productId]
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new AppError(404, 'PRODUCT_IMAGE_NOT_FOUND', 'Product image not found.');
    }

    await client.query(
      `DELETE FROM public.product_images
       WHERE id = $1 AND product_id = $2`,
      [imageId, productId]
    );

    let promotedPrimaryImageId: string | null = null;
    if (target.is_primary) {
      const nextRes = await client.query<{ id: string }>(
        `SELECT id
         FROM public.product_images
         WHERE product_id = $1
         ORDER BY display_order ASC, created_at ASC, id ASC
         LIMIT 1
         FOR UPDATE`,
        [productId]
      );
      const nextRow = nextRes.rows[0];
      if (nextRow) {
        await client.query(
          `UPDATE public.product_images
           SET is_primary = TRUE
           WHERE id = $1`,
          [nextRow.id]
        );
        promotedPrimaryImageId = nextRow.id;
      }
    }

    const images = await listImagesForProduct(client, productId);
    return {
      deletedImageId: target.id,
      storageBucket: target.storage_bucket,
      storagePath: target.storage_path,
      promotedPrimaryImageId,
      images,
    };
  });

  await deleteObjectFromStorage(
    txResult.storageBucket,
    txResult.storagePath,
    `Product image deletion storage cleanup (product=${productId}, image=${imageId})`
  );

  return {
    deleted_image_id: txResult.deletedImageId,
    promoted_primary_image_id: txResult.promotedPrimaryImageId,
    images: txResult.images,
  };
}