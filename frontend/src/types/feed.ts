// DTOs for the post, media and follow endpoints (docs/api/endpoints.md, docs/api/follows.md).
// Field names stay in the backend's snake_case; components read them directly.

export type MediaKind = 'image' | 'video';

/** Uploaded object. `url` is a short-lived presigned link (MEDIA_URL_TTL_SECONDS). */
export interface MediaResponse {
  id: string;
  kind: MediaKind;
  content_type: string;
  size_bytes: number;
  url: string;
}

/** Public identity plus whether the viewer follows this user. Never includes e-mail. */
export interface UserSummary {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  followed_by_me: boolean;
}

export interface PostResponse {
  id: string;
  author: UserSummary;
  body: string | null;
  media: MediaResponse[];
  created_at: string;
  edited_at: string | null;
  community_id: string | null;
  ai_assisted: boolean;
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
}

export interface PostCreateRequest {
  body?: string | null;
  media_ids?: string[];
}

/** Edits change the text only; media is fixed once a post is published. */
export interface PostUpdateRequest {
  body: string;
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
