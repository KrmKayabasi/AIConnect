import { apiFetch } from '@shared/api/client';
import { uploadFile, type UploadProgress } from '@shared/api/upload';
import type { CursorPage } from '@/types/api';
import type {
  FollowListKind,
  FollowResponse,
  MediaResponse,
  PostCreateRequest,
  PostResponse,
  PostUpdateRequest,
  UserSummary,
} from '@/types/feed';

export interface PageParams {
  cursor?: string | null;
  limit?: number;
}

function withPage(path: string, { cursor, limit }: PageParams = {}): string {
  const params = new URLSearchParams();
  if (limit) {
    params.set('limit', String(limit));
  }
  if (cursor) {
    params.set('cursor', cursor);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

const id = (value: string) => encodeURIComponent(value);

/** `POST /posts` — text, up to four images or one video (FR-11). */
export function createPost(payload: PostCreateRequest): Promise<PostResponse> {
  return apiFetch<PostResponse>('/posts', { method: 'POST', body: payload });
}

/** `GET /posts/{post_id}` (FR-12). Also refreshes expired presigned media URLs. */
export function getPost(postId: string, signal?: AbortSignal): Promise<PostResponse> {
  return apiFetch<PostResponse>(`/posts/${id(postId)}`, { signal });
}

/** `PATCH /posts/{post_id}` — sends the text only; media cannot change (FR-13). */
export function updatePost(postId: string, payload: PostUpdateRequest): Promise<PostResponse> {
  return apiFetch<PostResponse>(`/posts/${id(postId)}`, {
    method: 'PATCH',
    body: { body: payload.body },
  });
}

/** `DELETE /posts/{post_id}` — author only (FR-14). */
export function deletePost(postId: string): Promise<void> {
  return apiFetch<void>(`/posts/${id(postId)}`, { method: 'DELETE' });
}

/** `GET /users/{user_id}/posts` — newest first, cursor paginated. */
export function listUserPosts(
  userId: string,
  page?: PageParams,
  signal?: AbortSignal,
): Promise<CursorPage<PostResponse>> {
  return apiFetch<CursorPage<PostResponse>>(withPage(`/users/${id(userId)}/posts`, page), {
    signal,
  });
}

export interface UploadMediaOptions {
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

/** `POST /media` — one image or video, returned unattached until a post uses it. */
export function uploadMedia(file: File, options: UploadMediaOptions = {}): Promise<MediaResponse> {
  return uploadFile<MediaResponse>('/media', file, options);
}

/** `DELETE /media/{media_id}` — removes an upload that no post uses yet. */
export function deleteMedia(mediaId: string): Promise<void> {
  return apiFetch<void>(`/media/${id(mediaId)}`, { method: 'DELETE' });
}

/** `PUT /users/{user_id}/followers/me` (FR-15). */
export function follow(userId: string): Promise<FollowResponse> {
  return apiFetch<FollowResponse>(`/users/${id(userId)}/followers/me`, { method: 'PUT' });
}

/** `DELETE /users/{user_id}/followers/me` (FR-15). */
export function unfollow(userId: string): Promise<FollowResponse> {
  return apiFetch<FollowResponse>(`/users/${id(userId)}/followers/me`, { method: 'DELETE' });
}

/** `GET /users/{user_id}/followers` (FR-16). */
export function listFollowers(
  userId: string,
  page?: PageParams,
  signal?: AbortSignal,
): Promise<CursorPage<UserSummary>> {
  return apiFetch<CursorPage<UserSummary>>(withPage(`/users/${id(userId)}/followers`, page), {
    signal,
  });
}

/** `GET /users/{user_id}/following` (FR-16). */
export function listFollowing(
  userId: string,
  page?: PageParams,
  signal?: AbortSignal,
): Promise<CursorPage<UserSummary>> {
  return apiFetch<CursorPage<UserSummary>>(withPage(`/users/${id(userId)}/following`, page), {
    signal,
  });
}

export function listFollows(
  userId: string,
  kind: FollowListKind,
  page?: PageParams,
  signal?: AbortSignal,
): Promise<CursorPage<UserSummary>> {
  return kind === 'followers'
    ? listFollowers(userId, page, signal)
    : listFollowing(userId, page, signal);
}
