import { apiFetch } from '@shared/api/client';
import { uploadFile, type UploadProgress } from '@shared/api/upload';
import type {
  AccessTokenResponse,
  AuthUser,
  AvatarResponse,
  InterestTag,
  LoginRequest,
  PublicProfileResponse,
  RegisterRequest,
  TagListResponse,
  UpdateProfileRequest,
  UserResponse,
} from '@/types/account';

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Accept only `http:`, `https:`, or safe single-slash relative `/` avatar URLs from the API. */
export function sanitizeAvatarUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  if (!trimmed || hasControlChar(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return null;
    }
    try {
      const resolved = new URL(trimmed, 'http://localhost');
      return resolved.origin === 'http://localhost' ? trimmed : null;
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

function sanitizeUserResponseAvatar(user: UserResponse): UserResponse {
  if (user && typeof user === 'object' && 'avatar_url' in user) {
    return {
      ...user,
      avatar_url: sanitizeAvatarUrl(user.avatar_url),
    };
  }
  return user;
}

function sanitizeProfileAvatar(profile: PublicProfileResponse): PublicProfileResponse {
  if (profile && typeof profile === 'object' && 'avatar_url' in profile) {
    return {
      ...profile,
      avatar_url: sanitizeAvatarUrl(profile.avatar_url),
    };
  }
  return profile;
}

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
    avatarUrl: sanitizeAvatarUrl(dto.avatar_url),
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
export async function login(payload: LoginRequest): Promise<AccessTokenResponse> {
  const response = await apiFetch<AccessTokenResponse>('/auth/login', {
    method: 'POST',
    body: payload,
    skipAuth: true,
    credentials: 'include',
  });
  return response?.user
    ? { ...response, user: sanitizeUserResponseAvatar(response.user) }
    : response;
}

/** Exchange the HttpOnly refresh cookie for a fresh access token (`POST /api/v1/auth/refresh`). */
export async function refresh(): Promise<AccessTokenResponse> {
  const response = await apiFetch<AccessTokenResponse>('/auth/refresh', {
    method: 'POST',
    skipAuth: true,
    credentials: 'include',
  });
  return response?.user
    ? { ...response, user: sanitizeUserResponseAvatar(response.user) }
    : response;
}

/** End the current session on the server and clear the refresh cookie (`POST /api/v1/auth/logout`). */
export function logout(): Promise<void> {
  return apiFetch<void>('/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
}

/** Public profile by user UUID (`GET /api/v1/users/{user_id}`). */
export async function getProfile(
  userId: string,
  signal?: AbortSignal,
): Promise<PublicProfileResponse> {
  const profile = await apiFetch<PublicProfileResponse>(`/users/${encodeURIComponent(userId)}`, {
    signal,
  });
  return sanitizeProfileAvatar(profile);
}

/** Public profile by username, case-insensitive (`GET /api/v1/users/by-username/{username}`). */
export async function getProfileByUsername(
  username: string,
  signal?: AbortSignal,
): Promise<PublicProfileResponse> {
  const profile = await apiFetch<PublicProfileResponse>(
    `/users/by-username/${encodeURIComponent(username)}`,
    {
      signal,
    },
  );
  return sanitizeProfileAvatar(profile);
}

/** Fetch the currently authenticated user profile (`GET /api/v1/users/me`). */
export async function getMe(): Promise<UserResponse> {
  const user = await apiFetch<UserResponse>('/users/me', {
    method: 'GET',
    credentials: 'include',
  });
  return sanitizeUserResponseAvatar(user);
}

/** Update own display name, bio, and/or interest tag IDs (`PATCH /api/v1/users/me`). */
export async function updateMe(payload: UpdateProfileRequest): Promise<PublicProfileResponse> {
  const profile = await apiFetch<PublicProfileResponse>('/users/me', {
    method: 'PATCH',
    body: payload,
  });
  return sanitizeProfileAvatar(profile);
}

export interface UploadAvatarOptions {
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

/** Upload or replace own avatar (`PUT /api/v1/users/me/avatar`) with progress and cancellation. */
export async function uploadAvatar(
  file: Blob,
  options: UploadAvatarOptions = {},
): Promise<AvatarResponse> {
  const response = await uploadFile<AvatarResponse>('/users/me/avatar', file, {
    method: 'PUT',
    fieldName: 'file',
    onProgress: options.onProgress,
    signal: options.signal,
  });
  return {
    ...response,
    avatar_url: sanitizeAvatarUrl(response?.avatar_url) ?? '',
  };
}

/** Remove own avatar (`DELETE /api/v1/users/me/avatar`). */
export function removeAvatar(): Promise<void> {
  return apiFetch<void>('/users/me/avatar', {
    method: 'DELETE',
  });
}

/** Delete own account after password re-authentication (`POST /api/v1/users/me/deletion`). */
export function deleteAccount(password: string): Promise<void> {
  return apiFetch<void>('/users/me/deletion', {
    method: 'POST',
    body: { password },
    credentials: 'include',
  });
}

/** Complete alphabetical tag taxonomy for interest selection (`GET /api/v1/tags`). */
export async function getTags(signal?: AbortSignal): Promise<InterestTag[]> {
  const response = await apiFetch<TagListResponse>('/tags', { signal });
  return Array.isArray(response?.items) ? response.items : [];
}
