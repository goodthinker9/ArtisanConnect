export type ReviewVisibilityFilter = 'all' | 'visible' | 'hidden';

export interface AdminReviewRecord {
  id: string;
  product_id: string;
  product_name: string;
  order_item_id: string;
  order_reference: string | null;
  rating: number;
  title: string | null;
  comment: string | null;
  is_visible: boolean;
  reviewer_name: string;
  created_at: string;
  updated_at: string;
}

export interface ReviewsPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface AdminReviewsResponse {
  reviews: AdminReviewRecord[];
  pagination: ReviewsPagination;
}

export interface AdminReviewMutationResponse {
  review: AdminReviewRecord;
}

export interface ListAdminReviewsParams {
  page: number;
  limit: number;
  visibility?: ReviewVisibilityFilter;
  rating?: number;
  product_id?: string;
  search?: string;
}
