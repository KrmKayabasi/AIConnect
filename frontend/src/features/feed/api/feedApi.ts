import { apiFetch } from '@shared/api/client';
import { buildQuery } from '@shared/api/query';
import { uploadFile, type UploadProgress } from '@shared/api/upload';
import type { CursorPage } from '@/types/api';
import type {
  CommentCreateRequest,
  CommentResponse,
  CommentUpdateRequest,
  FollowListKind,
  FollowResponse,
  LikeResponse,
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

/** Accepts either a cursor string/null directly or a `{ cursor, limit }` object. */
export type PageCursorOrParams = string | null | PageParams;

function toPageParams(page?: PageCursorOrParams): PageParams {
  if (typeof page === 'string' || page === null) {
    return { cursor: page };
  }
  return page ?? {};
}

function withPage(path: string, page?: PageCursorOrParams): string {
  const { cursor, limit } = toPageParams(page);
  return `${path}${buildQuery({ limit: limit || undefined, cursor })}`;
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

/** `PATCH /posts/{post_id}` — sends the text (and optional AI provenance); media cannot change (FR-13, FR-68). */
export function updatePost(postId: string, payload: PostUpdateRequest): Promise<PostResponse> {
  return apiFetch<PostResponse>(`/posts/${id(postId)}`, {
    method: 'PATCH',
    body: {
      body: payload.body,
      ...(payload.ai_suggestion_id ? { ai_suggestion_id: payload.ai_suggestion_id } : {}),
    },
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

/**
 * `GET /feed` — the Following feed: posts by the caller, the people they follow and the
 * communities they joined, newest first (FR-21).
 */
export function getFeed(
  page?: PageCursorOrParams,
  signal?: AbortSignal,
): Promise<CursorPage<PostResponse>> {
  return apiFetch<CursorPage<PostResponse>>(withPage('/feed', page), { signal });
}

/** `GET /feed/latest` — everyone's posts, newest first; also works signed out (FR-88). */
export function getLatestFeed(
  page?: PageCursorOrParams,
  signal?: AbortSignal,
): Promise<CursorPage<PostResponse>> {
  return apiFetch<CursorPage<PostResponse>>(withPage('/feed/latest', page), { signal });
}

/** `PUT /posts/{post_id}/likes/me` — idempotent like, returning authoritative count (FR-17). */
export function likePost(postId: string): Promise<LikeResponse> {
  return apiFetch<LikeResponse>(`/posts/${id(postId)}/likes/me`, { method: 'PUT' });
}

/** `DELETE /posts/{post_id}/likes/me` — idempotent unlike, returning authoritative count (FR-17). */
export function unlikePost(postId: string): Promise<LikeResponse> {
  return apiFetch<LikeResponse>(`/posts/${id(postId)}/likes/me`, { method: 'DELETE' });
}

/** `GET /posts/{post_id}/comments` — root comments newest first with cursor pagination (FR-18). */
export function listComments(
  postId: string,
  page?: PageCursorOrParams,
  signal?: AbortSignal,
): Promise<CursorPage<CommentResponse>> {
  return apiFetch<CursorPage<CommentResponse>>(withPage(`/posts/${id(postId)}/comments`, page), {
    signal,
  });
}

/** `GET /comments/{comment_id}/replies` — direct replies oldest first with cursor pagination (FR-18). */
export function listReplies(
  commentId: string,
  page?: PageCursorOrParams,
  signal?: AbortSignal,
): Promise<CursorPage<CommentResponse>> {
  return apiFetch<CursorPage<CommentResponse>>(
    withPage(`/comments/${id(commentId)}/replies`, page),
    {
      signal,
    },
  );
}

/** `POST /posts/{post_id}/comments` — add a root comment or a reply (FR-18). */
export function createComment(
  postId: string,
  payload: CommentCreateRequest,
): Promise<CommentResponse> {
  const body =
    payload.parent_id !== undefined && payload.parent_id !== null
      ? { body: payload.body, parent_id: payload.parent_id }
      : { body: payload.body };
  return apiFetch<CommentResponse>(`/posts/${id(postId)}/comments`, {
    method: 'POST',
    body,
  });
}

/** `PATCH /comments/{comment_id}` — edit own comment text (FR-19). */
export function updateComment(
  commentId: string,
  payload: CommentUpdateRequest,
): Promise<CommentResponse> {
  return apiFetch<CommentResponse>(`/comments/${id(commentId)}`, {
    method: 'PATCH',
    body: { body: payload.body },
  });
}

/** `DELETE /comments/{comment_id}` — remove a leaf or anonymize a parent to `[deleted]` (FR-20). */
export function deleteComment(commentId: string): Promise<void> {
  return apiFetch<void>(`/comments/${id(commentId)}`, { method: 'DELETE' });
}
