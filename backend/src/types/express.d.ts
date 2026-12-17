export type UserRole = 'customer' | 'artisan' | 'admin';
export type AccountStatus = 'active' | 'suspended' | 'deactivated';

export interface AuthenticatedUser {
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

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export {};
