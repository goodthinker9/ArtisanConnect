export type UserRole = 'customer' | 'artisan' | 'admin';
export type AccountStatus = 'active' | 'suspended' | 'deactivated';

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  phone_number: string | null;
  role: UserRole;
  account_status: AccountStatus;
  avatar_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface ArtisanSummary {
  id: string;
  business_name: string;
  slug: string;
  craft_specialty: string;
  verification_status: string;
  is_accepting_orders: boolean;
}

export interface AuthMeData {
  user: AdminUser;
  artisan_profile: ArtisanSummary | null;
}

export interface UserAccountResponse {
  user: AdminUser;
}

export interface UpdateMyAccountInput {
  full_name?: string;
  phone_number?: string | null;
}

export type AuthPhase =
  | 'initializing'
  | 'unauthenticated'
  | 'authenticated'
  | 'unauthorized'
  | 'verification_error';

export interface SignInResult {
  ok: boolean;
  error?: string;
}
