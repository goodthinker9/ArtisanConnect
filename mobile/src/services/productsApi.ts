import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  PublicProductDetail,
  PublicProductDetailData,
  PublicProductListData,
  PublicProductQueryParams,
  PublicProductSummary,
} from '@/types/product';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function formatCatalogError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 404 && error.code === 'PRODUCT_NOT_FOUND') {
      return 'This product is no longer available.';
    }
    return error.message || 'Could not load products from the server.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not load products from the server.';
}

function buildPublicProductsQuery(params: PublicProductQueryParams): string {
  const parts: string[] = [];

  if (params.page !== undefined) {
    parts.push(`page=${encodeURIComponent(String(Math.max(1, Math.floor(params.page))))}`);
  }
  if (params.limit !== undefined) {
    parts.push(
      `limit=${encodeURIComponent(
        String(Math.max(1, Math.min(50, Math.floor(params.limit))))
      )}`
    );
  }
  const trimmedSearch = params.search?.trim().slice(0, 100);
  if (trimmedSearch) {
    parts.push(`search=${encodeURIComponent(trimmedSearch)}`);
  }
  if (params.category_id && isValidUuid(params.category_id)) {
    parts.push(`category_id=${encodeURIComponent(params.category_id.trim())}`);
  }
  if (params.artisan_profile_id && isValidUuid(params.artisan_profile_id)) {
    parts.push(`artisan_profile_id=${encodeURIComponent(params.artisan_profile_id.trim())}`);
  }
  if (
    typeof params.min_price === 'number' &&
    Number.isFinite(params.min_price) &&
    params.min_price >= 0
  ) {
    parts.push(`min_price=${encodeURIComponent(String(params.min_price))}`);
  }
  if (
    typeof params.max_price === 'number' &&
    Number.isFinite(params.max_price) &&
    params.max_price >= 0
  ) {
    parts.push(`max_price=${encodeURIComponent(String(params.max_price))}`);
  }
  if (params.sort) {
    parts.push(`sort=${encodeURIComponent(params.sort)}`);
  }

  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

export async function listPublicProducts(
  params: PublicProductQueryParams = {},
  signal?: AbortSignal
): Promise<PublicProductListData> {
  const queryString = buildPublicProductsQuery(params);
  const response = await apiRequest<{ data: PublicProductListData }>(
    `/api/v1/products${queryString}`,
    { signal }
  );

  if (
    !response?.data ||
    !Array.isArray(response.data.products) ||
    !response.data.pagination ||
    typeof response.data.pagination.page !== 'number' ||
    typeof response.data.pagination.limit !== 'number' ||
    typeof response.data.pagination.total !== 'number' ||
    typeof response.data.pagination.total_pages !== 'number'
  ) {
    throw new Error('Public products API returned an unexpected response.');
  }

  return response.data;
}

export async function getPublicProduct(
  productId: string,
  signal?: AbortSignal
): Promise<PublicProductDetail> {
  const trimmedId = productId.trim();
  const response = await apiRequest<{ data: PublicProductDetailData }>(
    `/api/v1/products/${encodeURIComponent(trimmedId)}`,
    { signal }
  );

  const product = response?.data?.product;
  if (
    !product ||
    typeof product.id !== 'string' ||
    typeof product.name !== 'string' ||
    !product.category ||
    !product.artisan ||
    !Array.isArray(product.images) ||
    !Array.isArray(product.options) ||
    !Array.isArray(product.variants)
  ) {
    throw new Error('Public product API returned an unexpected product payload.');
  }

  return product;
}

export function toProductCardItem(product: PublicProductSummary): {
  id: string;
  name: string;
  artisanName: string;
  priceEtb: number;
  image: string | null;
  imageAlt: string;
  inStock: boolean;
} {
  const imageUrl =
    product.primary_image?.image_url ?? product.images[0]?.image_url ?? null;
  const imageAlt =
    product.primary_image?.alt_text ?? product.images[0]?.alt_text ?? product.name;
  const priceEtb = product.default_variant
    ? product.default_variant.price_etb
    : product.base_price_etb;

  return {
    id: product.id,
    name: product.name,
    artisanName: product.artisan.business_name,
    priceEtb,
    image: imageUrl,
    imageAlt,
    inStock: product.in_stock,
  };
}

export { ApiError, ApiNetworkError };
