export type ProductModerationStatus =
  | 'draft'
  | 'pending'
  | 'published'
  | 'rejected'
  | 'archived';

export type ProductQueueFilter = 'all' | ProductModerationStatus;

export type ProductOverviewStatus =
  | 'pending'
  | 'published'
  | 'rejected'
  | 'draft';

export type ProductStatCardState =
  | { status: 'loading' }
  | { status: 'ready'; count: number }
  | { status: 'error'; message: string };

export type ProductOverviewCounts = Record<
  ProductOverviewStatus,
  ProductStatCardState
>;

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

export interface ProductModerationHistory {
  id: string;
  product_id: string;
  reviewer_id: string;
  previous_status: ProductModerationStatus | string;
  decision: 'approved' | 'rejected' | string;
  review_notes: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface ProductModerationVariant {
  id: string;
  title: string;
  price_etb: number;
  stock_quantity: number;
  is_default: boolean;
  is_available: boolean;
}

export interface AdminProductCategory {
  id: string;
  name: string;
  slug: string;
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
  status: ProductModerationStatus | string;
  rejection_reason: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  category: AdminProductCategory;
  artisan: AdminProductArtisan;
  default_variant: ProductModerationVariant | null;
  images: ProductModerationImage[];
  options: ProductModerationOption[];
  variants: ProductModerationVariant[];
  moderation_history: ProductModerationHistory[];
}

export interface AdminProductDetailResponse {
  product: AdminProductRecord;
}

export interface ProductPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface AdminProductsQueueResponse {
  products: AdminProductRecord[];
  pagination: ProductPagination;
}

export type ProductModerationActionType = 'approve' | 'reject';

export interface ApproveProductInput {
  review_notes?: string;
}

export interface RejectProductInput {
  rejection_reason: string;
  review_notes?: string;
}

export interface ListAdminProductsParams {
  status?: ProductModerationStatus;
  search?: string;
  page: number;
  limit: number;
}
