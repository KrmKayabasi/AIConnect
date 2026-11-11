export type UserRole = 'member' | 'admin';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  initials: string;
  bio?: string;
  interests?: string[];
  avatarUrl?: string | null;
  role: UserRole;
}
