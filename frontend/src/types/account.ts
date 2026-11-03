export type UserRole = 'member' | 'group_owner' | 'administrator';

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
