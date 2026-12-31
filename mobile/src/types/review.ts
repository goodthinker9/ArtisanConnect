export interface PublicReviewRecord {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  reviewer_name: string;
  is_verified_purchase: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerReviewRecord {
  id: string;
  order_item_id: string;
  product_id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  is_visible: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductReviewsSummary {
  average_rating: number;
  review_count: number;
}

export interface ReviewsPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface ProductReviewsResult {
  reviews: PublicReviewRecord[];
  summary: ProductReviewsSummary;
  pagination: ReviewsPagination;
}

export interface CreateReviewInput {
  order_item_id: string;
  rating: number;
  title?: string | null;
  comment?: string | null;
}

export interface UpdateReviewInput {
  rating?: number;
  title?: string | null;
  comment?: string | null;
}

export interface DeleteReviewResult {
  deleted_review_id: string;
}
