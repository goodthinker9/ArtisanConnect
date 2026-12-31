import { PoolClient } from 'pg';

import { withAnonymousUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { ListPublicProductsQuery, PublicProductSort } from './products.schemas';

export interface PublicProductCategory {
  id: string;
  name: string;
  slug: string;
}

export interface PublicProductArtisanSummary {
  id: string;
  business_name: string;
  slug: string;
  region: string;
  city: string;
  profile_image_url: string | null;
  is_accepting_orders: boolean;
}

export interface PublicProductArtisanDetail extends PublicProductArtisanSummary {
  craft_specialty: string;
  bio: string | null;
}

export interface PublicProductPrimaryImage {
  id: string;
  image_url: string;
  alt_text: string;
}

export interface PublicProductImage extends PublicProductPrimaryImage {
  display_order: number;
  is_primary: boolean;
}

export interface PublicProductOptionValue {
  id: string;
  value: string;
  display_order: number;
}

export interface PublicProductOption {
  id: string;
  name: string;
  is_required: boolean;
  display_order: number;
  values: PublicProductOptionValue[];
}

export interface PublicProductVariant {
  id: string;
  title: string;
  price_etb: number;
  stock_quantity: number;
  is_default: boolean;
  is_available: boolean;
}

export interface PublicProductDetailVariant extends PublicProductVariant {
  option_value_ids: string[];
}

export interface PublicProductSummary {
  id: string;
  name: string;
  slug: string;
  base_price_etb: number;
  origin_region: string;
  is_handmade: boolean;
  published_at: string | null;
  category: PublicProductCategory;
  artisan: PublicProductArtisanSummary;
  primary_image: PublicProductPrimaryImage | null;
  images: PublicProductImage[];
  default_variant: PublicProductVariant | null;
  in_stock: boolean;
}

export interface PublicProductDetail {
  id: string;
  name: string;
  slug: string;
  description: string;
  base_price_etb: number;
  materials: unknown[];
  craftsmanship: string | null;
  origin_region: string;
  specifications: unknown[];
  is_handmade: boolean;
  published_at: string | null;
  created_at: string;
  category: PublicProductCategory;
  artisan: PublicProductArtisanDetail;
  images: PublicProductImage[];
  options: PublicProductOption[];
  variants: PublicProductDetailVariant[];
  default_variant: PublicProductDetailVariant | null;
}

export interface PaginatedPublicProductsResult {
  products: PublicProductSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

const PUBLIC_ELIGIBILITY_PREDICATE = `
  p.status = 'published'
  AND ap.verification_status = 'approved'
  AND public.is_public_eligible_artisan(p.artisan_profile_id) = TRUE
  AND c.is_active = TRUE
`;

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

function encodeStoragePath(objectPath: string): string {
  return objectPath
    .replace(/^\/+/, '')
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildPublicStorageUrl(bucket: string, objectPath: string): string {
  return `${env.SUPABASE_URL}/storage/v1/object/public/${bucket}/${encodeStoragePath(objectPath)}`;
}

function buildProfileImageUrl(
  bucket: string | null | undefined,
  objectPath: string | null | undefined
): string | null {
  if (!bucket || !objectPath) return null;
  return buildPublicStorageUrl(bucket, objectPath);
}

function buildOrderBySql(sort: PublicProductSort): string {
  switch (sort) {
    case 'price_asc':
      return 'ORDER BY p.base_price_etb ASC, p.id DESC';
    case 'price_desc':
      return 'ORDER BY p.base_price_etb DESC, p.id DESC';
    case 'newest_images_first':
      return `ORDER BY CASE WHEN EXISTS (
               SELECT 1
               FROM public.product_images pi
               WHERE pi.product_id = p.id
             ) THEN 0 ELSE 1 END ASC,
             p.published_at DESC NULLS LAST,
             p.created_at DESC,
             p.id DESC`;
    case 'newest':
    default:
      return 'ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC, p.id DESC';
  }
}

function mapImageRow(row: {
  id: string;
  storage_bucket: string;
  storage_path: string;
  alt_text: string;
  display_order: number;
  is_primary: boolean;
}): PublicProductImage {
  return {
    id: row.id,
    image_url: buildPublicStorageUrl(row.storage_bucket, row.storage_path),
    alt_text: row.alt_text,
    display_order: row.display_order,
    is_primary: row.is_primary,
  };
}

function pickPrimaryImage(images: PublicProductImage[]): PublicProductPrimaryImage | null {
  if (images.length === 0) return null;
  const primary = images.find((img) => img.is_primary) ?? images[0];
  return {
    id: primary.id,
    image_url: primary.image_url,
    alt_text: primary.alt_text,
  };
}

async function loadImagesByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, PublicProductImage[]>> {
  const byProduct = new Map<string, PublicProductImage[]>();
  if (productIds.length === 0) return byProduct;

  const result = await client.query<{
    id: string;
    product_id: string;
    storage_bucket: string;
    storage_path: string;
    alt_text: string;
    display_order: number;
    is_primary: boolean;
  }>(
    `SELECT id, product_id, storage_bucket, storage_path, alt_text, display_order, is_primary
     FROM public.product_images
     WHERE product_id = ANY($1::uuid[])
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of result.rows) {
    const list = byProduct.get(row.product_id) ?? [];
    list.push(mapImageRow(row));
    byProduct.set(row.product_id, list);
  }
  return byProduct;
}

async function loadVariantSummariesByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<{
  defaultByProduct: Map<string, PublicProductVariant>;
  inStockByProduct: Map<string, boolean>;
}> {
  const defaultByProduct = new Map<string, PublicProductVariant>();
  const inStockByProduct = new Map<string, boolean>();
  if (productIds.length === 0) {
    return { defaultByProduct, inStockByProduct };
  }

  const result = await client.query<{
    id: string;
    product_id: string;
    title: string;
    price_etb: string;
    stock_quantity: number;
    is_default: boolean;
    is_available: boolean;
  }>(
    `SELECT id, product_id, title, price_etb, stock_quantity, is_default, is_available
     FROM public.product_variants
     WHERE product_id = ANY($1::uuid[])
     ORDER BY is_default DESC, created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of result.rows) {
    if (row.is_default && !defaultByProduct.has(row.product_id)) {
      defaultByProduct.set(row.product_id, {
        id: row.id,
        title: row.title,
        price_etb: Number(row.price_etb),
        stock_quantity: row.stock_quantity,
        is_default: row.is_default,
        is_available: row.is_available,
      });
    }
    if (row.is_available && row.stock_quantity > 0) {
      inStockByProduct.set(row.product_id, true);
    }
  }

  return { defaultByProduct, inStockByProduct };
}

async function loadOptionsForProduct(
  client: PoolClient,
  productId: string
): Promise<PublicProductOption[]> {
  const optionsRes = await client.query<{
    id: string;
    name: string;
    is_required: boolean;
    display_order: number;
  }>(
    `SELECT id, name, is_required, display_order
     FROM public.product_options
     WHERE product_id = $1
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [productId]
  );

  if (optionsRes.rows.length === 0) return [];

  const optionIds = optionsRes.rows.map((opt) => opt.id);
  const valuesRes = await client.query<{
    id: string;
    option_id: string;
    value: string;
    display_order: number;
  }>(
    `SELECT id, option_id, value, display_order
     FROM public.product_option_values
     WHERE option_id = ANY($1::uuid[])
     ORDER BY display_order ASC, created_at ASC, id ASC`,
    [optionIds]
  );

  const valuesByOption = new Map<string, PublicProductOptionValue[]>();
  for (const row of valuesRes.rows) {
    const list = valuesByOption.get(row.option_id) ?? [];
    list.push({
      id: row.id,
      value: row.value,
      display_order: row.display_order,
    });
    valuesByOption.set(row.option_id, list);
  }

  return optionsRes.rows.map((opt) => ({
    id: opt.id,
    name: opt.name,
    is_required: opt.is_required,
    display_order: opt.display_order,
    values: valuesByOption.get(opt.id) ?? [],
  }));
}

async function loadDetailVariantsForProduct(
  client: PoolClient,
  productId: string
): Promise<PublicProductDetailVariant[]> {
  const variantsRes = await client.query<{
    id: string;
    title: string;
    price_etb: string;
    stock_quantity: number;
    is_default: boolean;
    is_available: boolean;
  }>(
    `SELECT id, title, price_etb, stock_quantity, is_default, is_available
     FROM public.product_variants
     WHERE product_id = $1
     ORDER BY is_default DESC, created_at ASC, id ASC`,
    [productId]
  );

  if (variantsRes.rows.length === 0) return [];

  const variantIds = variantsRes.rows.map((v) => v.id);
  const vovRes = await client.query<{
    variant_id: string;
    option_value_id: string;
  }>(
    `SELECT vov.variant_id, vov.option_value_id
     FROM public.variant_option_values vov
     JOIN public.product_options po ON po.id = vov.option_id
     JOIN public.product_option_values pov ON pov.id = vov.option_value_id
     WHERE vov.variant_id = ANY($1::uuid[])
     ORDER BY po.display_order ASC, pov.display_order ASC, vov.option_value_id ASC`,
    [variantIds]
  );

  const optionValuesByVariant = new Map<string, string[]>();
  for (const row of vovRes.rows) {
    const list = optionValuesByVariant.get(row.variant_id) ?? [];
    list.push(row.option_value_id);
    optionValuesByVariant.set(row.variant_id, list);
  }

  return variantsRes.rows.map((row) => ({
    id: row.id,
    title: row.title,
    price_etb: Number(row.price_etb),
    stock_quantity: row.stock_quantity,
    is_default: row.is_default,
    is_available: row.is_available,
    option_value_ids: optionValuesByVariant.get(row.id) ?? [],
  }));
}

export async function listPublicProducts(
  query: ListPublicProductsQuery
): Promise<PaginatedPublicProductsResult> {
  return withAnonymousUser(async (client) => {
    const params: unknown[] = [];
    const whereClauses: string[] = [PUBLIC_ELIGIBILITY_PREDICATE];

    if (query.category_id) {
      params.push(query.category_id);
      whereClauses.push(`p.category_id = $${params.length}`);
    }

    if (query.artisan_profile_id) {
      params.push(query.artisan_profile_id);
      whereClauses.push(`p.artisan_profile_id = $${params.length}`);
    }

    if (query.search) {
      params.push(`%${escapeLikePattern(query.search)}%`);
      const pIdx = `$${params.length}`;
      whereClauses.push(
        `(p.name ILIKE ${pIdx} ESCAPE '\\'
          OR p.description ILIKE ${pIdx} ESCAPE '\\'
          OR ap.business_name ILIKE ${pIdx} ESCAPE '\\'
          OR p.origin_region ILIKE ${pIdx} ESCAPE '\\')`
      );
    }

    if (query.min_price !== undefined) {
      params.push(query.min_price);
      whereClauses.push(`p.base_price_etb >= $${params.length}`);
    }

    if (query.max_price !== undefined) {
      params.push(query.max_price);
      whereClauses.push(`p.base_price_etb <= $${params.length}`);
    }

    const whereSql = `WHERE ${whereClauses.join(' AND ')}`;
    const offset = (query.page - 1) * query.limit;

    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM public.products p
       JOIN public.categories c ON c.id = p.category_id
       JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
       ${whereSql}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listParams = [...params, query.limit, offset];
    const limitParam = `$${listParams.length - 1}`;
    const offsetParam = `$${listParams.length}`;
    const orderBySql = buildOrderBySql(query.sort);

    const rowsRes = await client.query<{
      id: string;
      name: string;
      slug: string;
      base_price_etb: string;
      origin_region: string;
      is_handmade: boolean;
      published_at: string | null;
      category_id: string;
      category_name: string;
      category_slug: string;
      artisan_id: string;
      artisan_business_name: string;
      artisan_slug: string;
      artisan_region: string;
      artisan_city: string;
      artisan_profile_image_bucket: string;
      artisan_profile_image_path: string | null;
      artisan_is_accepting_orders: boolean;
    }>(
      `SELECT p.id, p.name, p.slug, p.base_price_etb, p.origin_region, p.is_handmade, p.published_at,
              c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
              ap.id AS artisan_id, ap.business_name AS artisan_business_name, ap.slug AS artisan_slug,
              ap.region AS artisan_region, ap.city AS artisan_city,
              ap.profile_image_bucket AS artisan_profile_image_bucket,
              ap.profile_image_path AS artisan_profile_image_path,
              ap.is_accepting_orders AS artisan_is_accepting_orders
       FROM public.products p
       JOIN public.categories c ON c.id = p.category_id
       JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
       ${whereSql}
       ${orderBySql}
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      listParams
    );

    const productIds = rowsRes.rows.map((r) => r.id);
    const imagesByProduct = await loadImagesByProductIds(client, productIds);
    const variantSummaries = await loadVariantSummariesByProductIds(client, productIds);

    const products: PublicProductSummary[] = rowsRes.rows.map((row) => {
      const images = imagesByProduct.get(row.id) ?? [];
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        base_price_etb: Number(row.base_price_etb),
        origin_region: row.origin_region,
        is_handmade: row.is_handmade,
        published_at: row.published_at,
        category: {
          id: row.category_id,
          name: row.category_name,
          slug: row.category_slug,
        },
        artisan: {
          id: row.artisan_id,
          business_name: row.artisan_business_name,
          slug: row.artisan_slug,
          region: row.artisan_region,
          city: row.artisan_city,
          profile_image_url: buildProfileImageUrl(
            row.artisan_profile_image_bucket,
            row.artisan_profile_image_path
          ),
          is_accepting_orders: row.artisan_is_accepting_orders,
        },
        primary_image: pickPrimaryImage(images),
        images,
        default_variant: variantSummaries.defaultByProduct.get(row.id) ?? null,
        in_stock: variantSummaries.inStockByProduct.get(row.id) ?? false,
      };
    });

    return {
      products,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  });
}

export async function getPublicProductById(productId: string): Promise<PublicProductDetail> {
  const product = await withAnonymousUser(async (client) => {
    const res = await client.query<{
      id: string;
      name: string;
      slug: string;
      description: string;
      base_price_etb: string;
      materials: unknown[] | null;
      craftsmanship: string | null;
      origin_region: string;
      specifications: unknown[] | null;
      is_handmade: boolean;
      published_at: string | null;
      created_at: string;
      category_id: string;
      category_name: string;
      category_slug: string;
      artisan_id: string;
      artisan_business_name: string;
      artisan_slug: string;
      artisan_craft_specialty: string;
      artisan_bio: string | null;
      artisan_region: string;
      artisan_city: string;
      artisan_profile_image_bucket: string;
      artisan_profile_image_path: string | null;
      artisan_is_accepting_orders: boolean;
    }>(
      `SELECT p.id, p.name, p.slug, p.description, p.base_price_etb, p.materials,
              p.craftsmanship, p.origin_region, p.specifications, p.is_handmade,
              p.published_at, p.created_at,
              c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
              ap.id AS artisan_id, ap.business_name AS artisan_business_name, ap.slug AS artisan_slug,
              ap.craft_specialty AS artisan_craft_specialty, ap.bio AS artisan_bio,
              ap.region AS artisan_region, ap.city AS artisan_city,
              ap.profile_image_bucket AS artisan_profile_image_bucket,
              ap.profile_image_path AS artisan_profile_image_path,
              ap.is_accepting_orders AS artisan_is_accepting_orders
       FROM public.products p
       JOIN public.categories c ON c.id = p.category_id
       JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
       WHERE p.id = $1
         AND ${PUBLIC_ELIGIBILITY_PREDICATE}`,
      [productId]
    );

    const row = res.rows[0];
    if (!row) return null;

    const imagesByProduct = await loadImagesByProductIds(client, [row.id]);
    const options = await loadOptionsForProduct(client, row.id);
    const variants = await loadDetailVariantsForProduct(client, row.id);

    const images = imagesByProduct.get(row.id) ?? [];
    const defaultVariant = variants.find((v) => v.is_default) ?? null;

    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      base_price_etb: Number(row.base_price_etb),
      materials: row.materials ?? [],
      craftsmanship: row.craftsmanship,
      origin_region: row.origin_region,
      specifications: row.specifications ?? [],
      is_handmade: row.is_handmade,
      published_at: row.published_at,
      created_at: row.created_at,
      category: {
        id: row.category_id,
        name: row.category_name,
        slug: row.category_slug,
      },
      artisan: {
        id: row.artisan_id,
        business_name: row.artisan_business_name,
        slug: row.artisan_slug,
        craft_specialty: row.artisan_craft_specialty,
        bio: row.artisan_bio,
        region: row.artisan_region,
        city: row.artisan_city,
        profile_image_url: buildProfileImageUrl(
          row.artisan_profile_image_bucket,
          row.artisan_profile_image_path
        ),
        is_accepting_orders: row.artisan_is_accepting_orders,
      },
      images,
      options,
      variants,
      default_variant: defaultVariant,
    };
  });

  if (!product) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
  }

  return product;
}
