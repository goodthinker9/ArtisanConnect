import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import { CategoryListData, ProductCategory } from '@/types/product';

export async function listPublicCategories(
  page = 1,
  limit = 50,
  signal?: AbortSignal
): Promise<CategoryListData> {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const response = await apiRequest<{ data: CategoryListData }>(
    `/api/v1/categories?page=${safePage}&limit=${safeLimit}`,
    { signal }
  );

  if (
    !response?.data ||
    !Array.isArray(response.data.categories) ||
    !response.data.pagination
  ) {
    throw new Error('Categories API returned an unexpected response.');
  }

  return response.data;
}

export async function getPublicCategory(
  categoryId: string,
  signal?: AbortSignal
): Promise<ProductCategory> {
  const response = await apiRequest<{ data: { category: ProductCategory } }>(
    `/api/v1/categories/${encodeURIComponent(categoryId)}`,
    { signal }
  );

  if (!response?.data?.category || typeof response.data.category.id !== 'string') {
    throw new Error('Category API returned an unexpected response.');
  }

  return response.data.category;
}

export { ApiError, ApiNetworkError };
