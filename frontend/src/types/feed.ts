// DTOs for the post, media and follow endpoints (docs/api/endpoints.md, docs/api/follows.md).
// Field names stay in the backend's snake_case; components read them directly.

export type MediaKind = 'image' | 'video';

/** Uploaded object. The URLs are short-lived presigned links (MEDIA_URL_TTL_SECONDS). */
export interface MediaResponse {
  id: string;
  kind: MediaKind;
  content_type: string;
  size_bytes: number;
  url: string;
  /** Smaller copy for cards and lists; null when `url` is already small, and for videos. */
  preview_url?: string | null;
}

/** Public identity plus whether the viewer follows this user. Never includes e-mail. */
export interface UserSummary {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  followed_by_me: boolean;
}

/** The community a post belongs to, as its card names it. */
export interface PostCommunity {
  id: string;
  name: string;
}

export interface PostResponse {
  id: string;
  author: UserSummary;
  body: string | null;
  media: MediaResponse[];
  created_at: string;
  edited_at: string | null;
  community_id: string | null;
  community: PostCommunity | null;
  ai_assisted: boolean;
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
}

export interface PostCreateRequest {
  community_id?: string;
  body?: string | null;
  media_ids?: string[];
  ai_suggestion_id?: string;
}

/** Edits change the text only; media is fixed once a post is published. */
export interface PostUpdateRequest {
  body: string;
  ai_suggestion_id?: string;
}

/** Resulting relation and counts, returned by both follow (PUT) and unfollow (DELETE). */
export interface FollowResponse {
  follower_id: string;
  followee_id: string;
  followed_by_me: boolean;
  follower_following_count: number;
  followee_follower_count: number;
}

export type FollowListKind = 'followers' | 'following';

/** Resulting like state for a post, returned by both PUT and DELETE (FR-17). */
export interface LikeResponse {
  post_id: string;
  liked_by_me: boolean;
  like_count: number;
}

/** Request payload for adding a comment or a threaded reply (FR-18). */
export interface CommentCreateRequest {
  body: string;
  parent_id?: string | null;
}

/** Request payload for editing a comment's text (FR-19). */
export interface CommentUpdateRequest {
  body: string;
}

/** A comment; `author` and `body` are null for a `[deleted]` placeholder (FR-20). */
export interface CommentResponse {
  id: string;
  parent_id: string | null;
  author: UserSummary | null;
  body: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  reply_count: number;
}
