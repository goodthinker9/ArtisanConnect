export type ArtisanVerificationStatus =
  | 'not_submitted'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'suspended';

export interface ArtisanProfile {
  id: string;
  user_id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  bio: string | null;
  region: string;
  city: string;
  profile_image_bucket: string;
  profile_image_path: string | null;
  profile_image_metadata: Record<string, unknown>;
  verification_status: ArtisanVerificationStatus;
  is_accepting_orders: boolean;
  verified_at: string | null;
  verified_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateArtisanProfileInput {
  business_name: string;
  slug: string;
  craft_specialty: string;
  bio?: string | null;
  region: string;
  city: string;
  profile_image_path?: string | null;
  profile_image_metadata?: Record<string, unknown>;
  is_accepting_orders?: boolean;
}

export interface UpdateArtisanProfileInput {
  business_name?: string;
  slug?: string;
  craft_specialty?: string;
  bio?: string | null;
  region?: string;
  city?: string;
  profile_image_path?: string | null;
  profile_image_metadata?: Record<string, unknown>;
  is_accepting_orders?: boolean;
}

export type ArtisanDocumentType =
  | 'national_id'
  | 'business_license'
  | 'craft_certificate'
  | 'workshop_photo'
  | 'other';

export type ArtisanDocumentStatus =
  | 'submitted'
  | 'accepted'
  | 'rejected'
  | 'superseded';

export interface ArtisanDocument {
  id: string;
  artisan_profile_id: string;
  submission_round: number;
  document_type: ArtisanDocumentType;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  document_status: ArtisanDocumentStatus;
  notes: string | null;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
}

export interface ArtisanDocumentDownload {
  signed_url: string;
  expires_in: number;
  document: ArtisanDocument;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface ArtisanReview {
  id: string;
  previous_status: string;
  decision: string;
  submission_round: number;
  review_notes: string | null;
  rejection_reasons: string[];
  created_at: string;
}

export interface ArtisanReviewList {
  reviews: ArtisanReview[];
  pagination: Pagination;
}

export interface UploadDocumentMetadata {
  document_type: ArtisanDocumentType;
  notes?: string;
}

export interface PublicArtisanSummary {
  id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  region: string;
  city: string;
  profile_image_url: string | null;
  representative_product_image_url: string | null;
  is_accepting_orders: boolean;
}

export interface PublicArtisanDetail extends PublicArtisanSummary {
  bio: string | null;
  verified_at: string | null;
  published_product_count: number;
}

export interface PublicArtisanListData {
  artisans: PublicArtisanSummary[];
  pagination: Pagination;
}