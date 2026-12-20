export type VerificationStatus =
  | 'not_submitted'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'suspended';

export type VerificationOverviewStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'suspended';

export type VerificationQueueFilter = 'all' | VerificationOverviewStatus;

export interface VerificationOwnerSummary {
  id: string;
  email: string;
  full_name: string;
  role: string;
  account_status: string;
  created_at: string;
}

export interface VerificationProfileRecord {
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
  verification_status: VerificationStatus;
  is_accepting_orders: boolean;
  verified_at: string | null;
  verified_by: string | null;
  created_at: string;
  updated_at: string;
  owner: VerificationOwnerSummary;
  document_count: number;
  latest_submission_round: number;
}

export interface VerificationPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface VerificationQueueResponse {
  profiles: VerificationProfileRecord[];
  pagination: VerificationPagination;
}

export interface VerificationDocumentItem {
  id: string;
  artisan_profile_id: string;
  submission_round: number;
  document_type: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  document_status: string;
  notes: string | null;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
  signed_url: string;
  expires_in: number;
}

export interface VerificationReviewRecord {
  id: string;
  artisan_profile_id: string;
  reviewer_id: string;
  previous_status: VerificationStatus | string;
  decision: 'approved' | 'rejected' | 'suspended' | 'reopened_pending' | string;
  submission_round: number;
  review_notes: string;
  rejection_reasons: unknown;
  created_at: string;
}

export interface VerificationDetailResponse {
  profile: VerificationProfileRecord;
  documents: VerificationDocumentItem[];
  reviews: VerificationReviewRecord[];
}

export type ModerationActionType = 'approve' | 'reject' | 'suspend' | 'reopen';

export interface ReviewNotesInput {
  review_notes: string;
}

export interface RejectVerificationInput {
  review_notes: string;
  rejection_reasons?: string[];
}

export interface ModerationUpdatedProfile {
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
  verification_status: VerificationStatus;
  is_accepting_orders: boolean;
  verified_at: string | null;
  verified_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ModerationActionResponse {
  profile: ModerationUpdatedProfile;
  review?: unknown;
}

export interface ListVerificationsParams {
  verification_status?: VerificationOverviewStatus;
  page: number;
  limit: number;
  search?: string;
}

export type StatCardState =
  | { status: 'loading' }
  | { status: 'ready'; count: number }
  | { status: 'error'; message: string };

export type VerificationOverviewCounts = Record<
  VerificationOverviewStatus,
  StatCardState
>;
