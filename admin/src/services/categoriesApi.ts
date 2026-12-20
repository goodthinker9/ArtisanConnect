import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  AdminCategoriesResponse,
  AdminCategoryRecord,
  CategoryMutationResponse,
  CreateCategoryInput,
  DeactivateCategoryResponse,
  ListAdminCategoriesParams,
  UpdateCategoryInput,
} from '../types/category';

function extractValidationDetails(details: unknown): string | null {
  if (!Array.isArray(details)) return null;
  const messages = details
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const msg = (item as { message?: unknown }).message;
      return typeof msg === 'string' && msg.trim().length > 0 ? msg.trim() : null;
    })
    .filter((msg): msg is string => msg !== null);

  if (messages.length === 0) return null;
  return messages.join(' ');
}

export function formatCategoryError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      if (error.code === 'FORBIDDEN_FIELD_UPDATE') {
        return error.message || 'One or more protected category fields cannot be modified.';
      }
      return error.message || 'Administrator privileges are required.';
    }
    if (error.status === 400 && error.code === 'VALIDATION_ERROR') {
      const detailMessage = extractValidationDetails(error.details);
      if (detailMessage) {
        return detailMessage;
      }
    }
    if (error.status === 404 && error.code === 'CATEGORY_NOT_FOUND') {
      return error.message || 'Category not found.';
    }
    if (error.status === 409 && error.code === 'CATEGORY_ALREADY_EXISTS') {
      return error.message || 'A category with this name or slug already exists.';
    }
    return error.message || 'Could not complete the category request.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not complete the category request.';
}

function parseCategoryRecord(raw: unknown): AdminCategoryRecord {
  const cat = raw as AdminCategoryRecord | undefined;
  if (
    !cat ||
    typeof cat.id !== 'string' ||
    typeof cat.name !== 'string' ||
    typeof cat.slug !== 'string' ||
    typeof cat.is_active !== 'boolean'
  ) {
    throw new Error('Categories API returned an unexpected category record.');
  }
  return cat;
}

/**
 * Lists admin marketplace categories (active, inactive, or all) with pagination.
 * Backend limit range is 1-100.
 */
export async function listAdminCategories(
  params: ListAdminCategoriesParams,
  signal?: AbortSignal
): Promise<AdminCategoriesResponse> {
  const clampedLimit = Math.max(1, Math.min(100, Math.floor(params.limit)));
  const safePage = Math.max(1, Math.floor(params.page));

  const query = new URLSearchParams({
    page: String(safePage),
    limit: String(clampedLimit),
  });

  if (params.is_active !== undefined) {
    query.set('is_active', String(params.is_active));
  }

  const result = await apiRequest<AdminCategoriesResponse>(
    `/api/v1/admin/categories?${query.toString()}`,
    { signal }
  );

  if (
    !result ||
    !Array.isArray(result.categories) ||
    !result.pagination ||
    typeof result.pagination.page !== 'number' ||
    typeof result.pagination.limit !== 'number' ||
    typeof result.pagination.total !== 'number' ||
    typeof result.pagination.total_pages !== 'number'
  ) {
    throw new Error('Categories API returned an unexpected list response.');
  }

  return result;
}

/**
 * Creates a new marketplace category. Omits blank optional fields so the backend
 * generates slug automatically and stores nulls cleanly.
 */
export async function createAdminCategory(
  input: CreateCategoryInput,
  signal?: AbortSignal
): Promise<AdminCategoryRecord> {
  const body: CreateCategoryInput = {
    name: input.name.trim(),
  };

  const trimmedSlug = input.slug?.trim().toLowerCase();
  if (trimmedSlug) {
    body.slug = trimmedSlug;
  }

  if (input.description !== undefined) {
    const trimmedDesc = input.description === null ? null : input.description.trim();
    if (trimmedDesc && trimmedDesc.length > 0) {
      body.description = trimmedDesc;
    } else if (input.description === null) {
      body.description = null;
    }
  }

  if (input.icon_name !== undefined && input.icon_name !== null) {
    const trimmedIcon = input.icon_name.trim();
    if (trimmedIcon.length > 0) {
      body.icon_name = trimmedIcon;
    }
  } else if (input.icon_name === null) {
    body.icon_name = null;
  }

  if (input.display_order !== undefined) {
    body.display_order = input.display_order;
  }

  if (input.is_active !== undefined) {
    body.is_active = input.is_active;
  }

  const result = await apiRequest<CategoryMutationResponse>('/api/v1/admin/categories', {
    method: 'POST',
    body,
    signal,
  });

  return parseCategoryRecord(result?.category);
}

/**
 * Updates only the modified fields of an existing marketplace category.
 * Cleared description/icon_name fields are sent explicitly as `null`.
 */
export async function updateAdminCategory(
  categoryId: string,
  input: UpdateCategoryInput,
  signal?: AbortSignal
): Promise<AdminCategoryRecord> {
  const body: UpdateCategoryInput = {};

  if (input.name !== undefined) {
    body.name = input.name.trim();
  }
  if (input.slug !== undefined) {
    body.slug = input.slug.trim().toLowerCase();
  }
  if (input.description !== undefined) {
    if (input.description === null) {
      body.description = null;
    } else {
      const trimmed = input.description.trim();
      body.description = trimmed.length > 0 ? trimmed : null;
    }
  }
  if (input.icon_name !== undefined) {
    if (input.icon_name === null) {
      body.icon_name = null;
    } else {
      const trimmed = input.icon_name.trim();
      body.icon_name = trimmed.length > 0 ? trimmed : null;
    }
  }
  if (input.display_order !== undefined) {
    body.display_order = input.display_order;
  }
  if (input.is_active !== undefined) {
    body.is_active = input.is_active;
  }

  const result = await apiRequest<CategoryMutationResponse>(
    `/api/v1/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: 'PATCH',
      body,
      signal,
    }
  );

  return parseCategoryRecord(result?.category);
}

/**
 * Soft-deactivates a category via `DELETE /api/v1/admin/categories/:id`
 * (`is_active = FALSE` without hard deletion).
 */
export async function deactivateAdminCategory(
  categoryId: string,
  signal?: AbortSignal
): Promise<DeactivateCategoryResponse> {
  const result = await apiRequest<DeactivateCategoryResponse>(
    `/api/v1/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: 'DELETE',
      signal,
    }
  );

  const category = parseCategoryRecord(result?.category);
  return {
    category,
    deactivated: Boolean(result?.deactivated),
  };
}
