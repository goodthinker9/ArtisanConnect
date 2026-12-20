export type CategoryStatusFilter = 'all' | 'active' | 'inactive';

export interface AdminCategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon_name: string | null;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategoryPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface AdminCategoriesResponse {
  categories: AdminCategoryRecord[];
  pagination: CategoryPagination;
}

export interface ListAdminCategoriesParams {
  page: number;
  limit: number;
  is_active?: boolean;
}

export interface CreateCategoryInput {
  name: string;
  slug?: string;
  description?: string | null;
  icon_name?: string | null;
  display_order?: number;
  is_active?: boolean;
}

export interface UpdateCategoryInput {
  name?: string;
  slug?: string;
  description?: string | null;
  icon_name?: string | null;
  display_order?: number;
  is_active?: boolean;
}

export interface CategoryMutationResponse {
  category: AdminCategoryRecord;
}

export interface DeactivateCategoryResponse {
  category: AdminCategoryRecord;
  deactivated: boolean;
}
