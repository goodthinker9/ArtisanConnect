export type UserRole = 'customer' | 'artisan' | 'admin';

export type AccountStatus = 'active' | 'suspended' | 'deactivated';

export interface AppUser {
  id: string;
  email: string;
  full_name: string | null;
  phone_number: string | null;
  role: UserRole;
  account_status: AccountStatus;
  avatar_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface ArtisanProfileSummary {
  id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  verification_status: string;
  is_accepting_orders: boolean;
}

export interface AuthMeResult {
  user: AppUser;
  artisan_profile: ArtisanProfileSummary | null;
}

export type AuthPhase =
  | 'initializing'
  | 'authenticated'
  | 'suspended'
  | 'identity_unavailable'
  | 'unauthenticated';

export interface AuthActionResult {
  ok: boolean;
  message?: string;
}

export interface SignUpResult extends AuthActionResult {
  needsEmailConfirmation?: boolean;
}

export interface SignUpInput {
  fullName: string;
  email: string;
  password: string;
}

export interface UpdateMyProfileInput {
  full_name?: string;
  phone_number?: string | null;
}
