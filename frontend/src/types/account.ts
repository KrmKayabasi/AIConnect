import type { UserRole } from './api';

export type { UserRole };

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  initials: string;
  bio?: string;
  interests?: string[];
  avatarUrl?: string | null;
  role: UserRole;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  identifier: string;
  password: string;
}

export interface UserResponse {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: UserRole;
  avatar_url: string | null;
}

export interface AccessTokenResponse {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  user: UserResponse;
}

export interface UserProfileResponse {
  id: string;
  username: string;
  email?: string;
  display_name: string;
  role: UserRole;
  bio: string | null;
  avatar_url: string | null;
  interests: string[];
  followers_count: number;
  following_count: number;
  is_following?: boolean;
  created_at: string;
  updated_at: string;
}

export interface InterestTag {
  id: string;
  name: string;
  slug: string;
}

export interface TagListResponse {
  items: InterestTag[];
}

/** `GET /users/by-username/{username}` and `/users/{user_id}` (FR-05). Never includes e-mail. */
export interface PublicProfileResponse {
  id: string;
  username: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  interest_tags: InterestTag[];
  follower_count: number;
  following_count: number;
  followed_by_me: boolean;
}

export interface UpdateProfileRequest {
  display_name?: string;
  bio?: string | null;
  interest_tag_ids?: string[];
}

export interface AvatarResponse {
  avatar_url: string;
}

export interface DeleteAccountRequest {
  password: string;
}

export interface ProfilePostSummary {
  id: string;
  author_username: string;
  author_display_name: string;
  author_avatar_url: string | null;
  body: string;
  community_name?: string | null;
  ai_assisted?: boolean;
  like_count: number;
  comment_count: number;
  created_at: string;
  relative_time: string;
}

export interface ProfileArticleSummary {
  id: string;
  title: string;
  topic_name: string;
  tags: string[];
  published_at: string;
}

export interface ProfileIssueSummary {
  id: string;
  title: string;
  status: 'open' | 'closed';
  has_accepted_solution: boolean;
  tags: string[];
  created_at: string;
}

export interface ProfileCursorPage<T> {
  items: T[];
  next_cursor: string | null;
}

export interface ApiFieldErrorItem {
  field: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error?: string;
  code?: string;
  detail?: string;
  errors?: ApiFieldErrorItem[] | null;
  request_id?: string;
  retry_after?: number;
}
