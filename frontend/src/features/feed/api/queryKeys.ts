import type { FollowListKind } from '@/types/feed';

/** React Query keys for the feed module. Profiles live under `['profiles', …]` in account. */
export const feedKeys = {
  post: (postId: string) => ['posts', postId] as const,
  userPosts: (userId: string) => ['users', userId, 'posts'] as const,
  follows: (userId: string, kind: FollowListKind) => ['users', userId, kind] as const,
  user: (userId: string) => ['users', userId] as const,
};

export const PROFILES_QUERY_KEY = ['profiles'] as const;
