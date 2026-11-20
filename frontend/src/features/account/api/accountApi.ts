import { apiFetch } from '@shared/api/client';
import type {
  AccessTokenResponse,
  AuthUser,
  LoginRequest,
  PublicProfileResponse,
  RegisterRequest,
  UserResponse,
} from '@/types/account';

/** Derive up to two uppercase avatar initials from a user's display name or username. */
export function deriveUserInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'U';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Map a backend snake_case `UserResponse` DTO into the frontend `AuthUser` view model. */
export function mapUserResponseToAuthUser(dto: UserResponse): AuthUser {
  const displayName = dto.display_name?.trim() || dto.username;
  return {
    id: dto.id,
    username: dto.username,
    displayName,
    email: dto.email,
    initials: deriveUserInitials(displayName),
    avatarUrl: dto.avatar_url ?? null,
    role: dto.role,
  };
}

/** Register a new member account (`POST /api/v1/auth/register`). */
export function register(payload: RegisterRequest): Promise<UserResponse> {
  return apiFetch<UserResponse>('/auth/register', {
    method: 'POST',
    body: payload,
    skipAuth: true,
    credentials: 'include',
  });
}

/** Sign in with username or e-mail and password (`POST /api/v1/auth/login`). */
export function login(payload: LoginRequest): Promise<AccessTokenResponse> {
  return apiFetch<AccessTokenResponse>('/auth/login', {
    method: 'POST',
    body: payload,
    skipAuth: true,
    credentials: 'include',
  });
}

/** Exchange the HttpOnly refresh cookie for a fresh access token (`POST /api/v1/auth/refresh`). */
export function refresh(): Promise<AccessTokenResponse> {
  return apiFetch<AccessTokenResponse>('/auth/refresh', {
    method: 'POST',
    skipAuth: true,
    credentials: 'include',
  });
}

/** End the current session on the server and clear the refresh cookie (`POST /api/v1/auth/logout`). */
export function logout(): Promise<void> {
  return apiFetch<void>('/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
}

/** Public profile by username, case-insensitive (`GET /api/v1/users/by-username/{username}`). */
export function getProfileByUsername(
  username: string,
  signal?: AbortSignal,
): Promise<PublicProfileResponse> {
  return apiFetch<PublicProfileResponse>(`/users/by-username/${encodeURIComponent(username)}`, {
    signal,
  });
}

/** Fetch the currently authenticated user profile (`GET /api/v1/users/me`). */
export function getMe(): Promise<UserResponse> {
  return apiFetch<UserResponse>('/users/me', {
    method: 'GET',
    credentials: 'include',
  });
}
