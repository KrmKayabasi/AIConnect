import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { setAccessToken } from '@shared/api/client';
import type { AuthUser } from '@/types/account';
import {
  AuthContext,
  STUB_ACCESS_TOKEN,
  STUB_DEFAULT_USER,
  type StubLoginInput,
} from './auth-context';

export interface AuthProviderProps {
  children: ReactNode;
}

function deriveInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'U';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessTokenState] = useState<string | null>(null);

  const login = useCallback((input?: StubLoginInput) => {
    const displayName = input?.displayName?.trim() || STUB_DEFAULT_USER.displayName;
    const username = input?.username?.trim() || STUB_DEFAULT_USER.username;
    const email = input?.email?.trim() || STUB_DEFAULT_USER.email;

    const nextUser: AuthUser = {
      ...STUB_DEFAULT_USER,
      displayName,
      username,
      email,
      initials: deriveInitials(displayName),
    };

    setAccessToken(STUB_ACCESS_TOKEN);
    setAccessTokenState(STUB_ACCESS_TOKEN);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => {
    setAccessToken(null);
    setAccessTokenState(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      isAuthenticated: Boolean(user && accessToken),
      login,
      logout,
    }),
    [user, accessToken, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
