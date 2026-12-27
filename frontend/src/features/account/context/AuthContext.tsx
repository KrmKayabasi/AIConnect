import {
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import {
  ApiError,
  getAccessToken,
  runSingleFlightRefresh,
  setAccessToken,
  setAuthFailureHandler,
  setTokenRefreshHandler,
} from '@shared/api/client';
import { getInitials } from '@shared/utils/initials';
import { clearRecentSearches } from '@shared/utils/recentSearches';
import type { AuthUser, LoginRequest, RegisterRequest, UserResponse } from '@/types/account';
import {
  getMe,
  login as loginApi,
  logout as logoutApi,
  mapUserResponseToAuthUser,
  refresh as refreshApi,
  register as registerApi,
  sanitizeAvatarUrl,
} from '../api/accountApi';
import { AuthContext, type LogoutOptions } from './auth-context';

export interface AuthProviderProps {
  children: ReactNode;
  /** Optional callback invoked when mid-session token refresh fails or a session is rejected. */
  onSessionExpired?: () => void;
}

/**
 * Provides in-memory JWT access-token state, cookie-backed session restoration on app start,
 * single-flight 401 refresh coordination, and explicit sign-out across the application.
 */
export function AuthProvider({ children, onSessionExpired }: AuthProviderProps) {
  const queryClient = useContext(QueryClientContext);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const authEpochRef = useRef(0);
  const isBootstrappingRef = useRef(true);
  const isLoggingOutRef = useRef(false);
  const inFlightLogoutRef = useRef<Promise<void> | null>(null);
  const pendingLogoutCallbackRef = useRef<(() => void) | undefined>(undefined);
  const pendingExpiredRedirectRef = useRef(false);
  const isMountedRef = useRef(true);
  const onSessionExpiredRef = useRef(onSessionExpired);
  onSessionExpiredRef.current = onSessionExpired;

  const clearLocalSession = useCallback((markExpired: boolean) => {
    setAccessToken(null);
    if (!markExpired) {
      pendingExpiredRedirectRef.current = false;
    }
    if (!isMountedRef.current) {
      return;
    }
    setAccessTokenState(null);
    setUser(null);
    setSessionExpired(markExpired);
  }, []);

  const handleAuthFailure = useCallback(() => {
    if (isLoggingOutRef.current || isBootstrappingRef.current) {
      return;
    }
    pendingExpiredRedirectRef.current = true;
    queryClient?.clear();
    clearLocalSession(true);
    onSessionExpiredRef.current?.();
  }, [clearLocalSession, queryClient]);

  const executeRefreshToken = useCallback(async (): Promise<string | null> => {
    const refreshStartEpoch = authEpochRef.current;
    try {
      const tokenResponse = await refreshApi();
      if (authEpochRef.current !== refreshStartEpoch) {
        return null;
      }
      if (isMountedRef.current && !isBootstrappingRef.current) {
        setAccessTokenState(tokenResponse.access_token);
        if (tokenResponse.user) {
          const nextUser = mapUserResponseToAuthUser(tokenResponse.user);
          setUser((prev) => (prev ? { ...prev, ...nextUser } : nextUser));
        }
        pendingExpiredRedirectRef.current = false;
        setSessionExpired(false);
      }
      return tokenResponse.access_token;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 503 || error.status === 0)) {
        throw error;
      }
      return null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    setTokenRefreshHandler(executeRefreshToken);
    setAuthFailureHandler(handleAuthFailure);

    let cancelled = false;
    const restoreEpoch = authEpochRef.current;
    isBootstrappingRef.current = true;

    const restoreSession = async () => {
      try {
        const refreshedToken = await runSingleFlightRefresh();
        if (cancelled || restoreEpoch !== authEpochRef.current) {
          return;
        }
        if (!refreshedToken) {
          clearLocalSession(false);
          return;
        }

        const me = await getMe();
        if (cancelled || restoreEpoch !== authEpochRef.current) {
          return;
        }
        const activeToken = getAccessToken() ?? refreshedToken;
        isBootstrappingRef.current = false;
        pendingExpiredRedirectRef.current = false;
        setAccessTokenState(activeToken);
        setUser(mapUserResponseToAuthUser(me));
        setSessionExpired(false);
      } catch {
        if (!cancelled && restoreEpoch === authEpochRef.current) {
          clearLocalSession(false);
        }
      } finally {
        if (!cancelled && restoreEpoch === authEpochRef.current) {
          isBootstrappingRef.current = false;
          setIsLoading(false);
        }
      }
    };

    void restoreSession();

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      setTokenRefreshHandler(null);
      setAuthFailureHandler(null);
    };
  }, [clearLocalSession, executeRefreshToken, handleAuthFailure]);

  const login = useCallback(
    async (payload: LoginRequest): Promise<AuthUser> => {
      const wasBootstrapping = isBootstrappingRef.current;
      const wasLoggingOut = isLoggingOutRef.current;
      const loginEpoch = ++authEpochRef.current;
      if (wasLoggingOut) {
        isLoggingOutRef.current = false;
        inFlightLogoutRef.current = null;
        pendingLogoutCallbackRef.current = undefined;
        setAccessToken(null);
        queryClient?.clear();
        clearRecentSearches();
        clearLocalSession(false);
      }
      try {
        const tokenResponse = await loginApi(payload);
        const mappedUser = mapUserResponseToAuthUser(tokenResponse.user);
        if (authEpochRef.current !== loginEpoch) {
          return mappedUser;
        }
        isBootstrappingRef.current = false;
        pendingExpiredRedirectRef.current = false;
        setAccessToken(tokenResponse.access_token);
        if (isMountedRef.current) {
          setAccessTokenState(tokenResponse.access_token);
          setUser(mappedUser);
          setSessionExpired(false);
          setIsLoading(false);
        }
        return mappedUser;
      } catch (error) {
        if (authEpochRef.current === loginEpoch && wasBootstrapping) {
          setAccessToken(null);
        }
        throw error;
      } finally {
        if (authEpochRef.current === loginEpoch) {
          isBootstrappingRef.current = false;
          if (isMountedRef.current) {
            setIsLoading(false);
          }
        }
      }
    },
    [clearLocalSession, queryClient],
  );

  const register = useCallback(async (payload: RegisterRequest): Promise<UserResponse> => {
    const createdUser = await registerApi(payload);
    pendingExpiredRedirectRef.current = false;
    if (isMountedRef.current) {
      setSessionExpired(false);
    }
    return createdUser;
  }, []);

  const logout = useCallback(
    async (options?: LogoutOptions): Promise<void> => {
      if (options?.localOnly) {
        ++authEpochRef.current;
        isBootstrappingRef.current = false;
        isLoggingOutRef.current = false;
        inFlightLogoutRef.current = null;
        pendingLogoutCallbackRef.current = undefined;
        pendingExpiredRedirectRef.current = false;
        setAccessToken(null);
        queryClient?.clear();
        clearRecentSearches();
        startTransition(() => {
          options.onBeforeStateClear?.();
          clearLocalSession(false);
          if (isMountedRef.current) {
            setIsLoading(false);
          }
        });
        return;
      }

      if (inFlightLogoutRef.current) {
        if (!pendingLogoutCallbackRef.current && options?.onBeforeStateClear) {
          pendingLogoutCallbackRef.current = options.onBeforeStateClear;
        }
        return inFlightLogoutRef.current;
      }

      pendingLogoutCallbackRef.current = options?.onBeforeStateClear;
      const logoutEpoch = ++authEpochRef.current;
      isBootstrappingRef.current = false;
      isLoggingOutRef.current = true;
      pendingExpiredRedirectRef.current = false;

      let logoutPromise: Promise<void> | null = null;
      logoutPromise = (async () => {
        try {
          await logoutApi();
        } catch {
          // Clear local session even if the server session was already expired or revoked
        } finally {
          if (authEpochRef.current === logoutEpoch) {
            const onBeforeStateClear = pendingLogoutCallbackRef.current;
            pendingLogoutCallbackRef.current = undefined;
            setAccessToken(null);
            queryClient?.clear();
            clearRecentSearches();
            startTransition(() => {
              onBeforeStateClear?.();
              clearLocalSession(false);
              if (isMountedRef.current) {
                setIsLoading(false);
              }
            });
            isLoggingOutRef.current = false;
          }
          if (inFlightLogoutRef.current === logoutPromise) {
            inFlightLogoutRef.current = null;
          }
        }
      })();

      inFlightLogoutRef.current = logoutPromise;
      return logoutPromise;
    },
    [clearLocalSession, queryClient],
  );

  const refreshSession = useCallback(async (): Promise<string | null> => {
    return runSingleFlightRefresh();
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    const refreshEpoch = authEpochRef.current;
    const me = await getMe();
    if (authEpochRef.current !== refreshEpoch) {
      return null;
    }
    const mappedUser = mapUserResponseToAuthUser(me);
    if (isMountedRef.current) {
      setUser(mappedUser);
    }
    return mappedUser;
  }, []);

  const clearSessionExpired = useCallback(() => {
    pendingExpiredRedirectRef.current = false;
    setSessionExpired(false);
  }, []);

  const consumeSessionExpiredRedirect = useCallback((): boolean => {
    if (!pendingExpiredRedirectRef.current) {
      return false;
    }
    pendingExpiredRedirectRef.current = false;
    return true;
  }, []);

  const acknowledgeSessionExpiredRedirect = useCallback(() => {
    pendingExpiredRedirectRef.current = false;
  }, []);

  const updateCurrentUser = useCallback((patch: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) {
        return prev;
      }
      const nextDisplayName = patch.displayName ?? prev.displayName;
      const nextAvatarUrl =
        patch.avatarUrl !== undefined ? sanitizeAvatarUrl(patch.avatarUrl) : prev.avatarUrl;
      return {
        ...prev,
        ...patch,
        avatarUrl: nextAvatarUrl,
        displayName: nextDisplayName,
        initials: patch.initials ?? getInitials(nextDisplayName),
      };
    });
  }, []);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      isAuthenticated: Boolean(user && accessToken),
      isLoading,
      sessionExpired,
      login,
      register,
      logout,
      refreshSession,
      refreshUser,
      clearSessionExpired,
      consumeSessionExpiredRedirect,
      acknowledgeSessionExpiredRedirect,
      updateCurrentUser,
    }),
    [
      user,
      accessToken,
      isLoading,
      sessionExpired,
      login,
      register,
      logout,
      refreshSession,
      refreshUser,
      clearSessionExpired,
      consumeSessionExpiredRedirect,
      acknowledgeSessionExpiredRedirect,
      updateCurrentUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
