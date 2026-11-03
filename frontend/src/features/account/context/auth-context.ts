import { createContext } from 'react';
import type { AuthUser } from '@/types/account';

export interface StubLoginInput {
  email?: string;
  displayName?: string;
  username?: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  login: (input?: StubLoginInput) => void;
  logout: () => void;
}

export const STUB_DEFAULT_USER: AuthUser = {
  id: 'stub-user-alperen',
  username: 'alperen',
  displayName: 'Alperen KARA',
  email: 'alperen@example.com',
  initials: 'AK',
  bio: 'Exploring open models, thoughtful software and practical AI.',
  interests: ['Open models', 'Computer vision'],
  avatarUrl: null,
  role: 'member',
};

export const STUB_ACCESS_TOKEN = 'stub-dev-jwt-access-token';

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);
