import { createContext } from 'react';
import type { AuthUser, LoginRequest, RegisterRequest, UserResponse } from '@/types/account';

export interface LogoutOptions {
  /** Optional callback invoked synchronously before clearing React auth state (e.g. navigating off a ProtectedRoute). */
  onBeforeStateClear?: () => void;
  /** Skip `POST /auth/logout` when the server already revoked all sessions (e.g. after account deletion). */
  localOnly?: boolean;
}

export interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionExpired: boolean;
  login: (payload: LoginRequest) => Promise<AuthUser>;
  register: (payload: RegisterRequest) => Promise<UserResponse>;
  logout: (options?: LogoutOptions) => Promise<void>;
  refreshSession: () => Promise<string | null>;
  refreshUser: () => Promise<AuthUser | null>;
  clearSessionExpired: () => void;
  consumeSessionExpiredRedirect: () => boolean;
  acknowledgeSessionExpiredRedirect: () => void;
  updateCurrentUser: (patch: Partial<AuthUser>) => void;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);
