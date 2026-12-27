import type { FollowListKind } from '@/types/feed';

/** React Query keys for the feed module. Profiles live under `['profiles', …]` in account. */
export const feedKeys = {
  feed: ['feed'] as const,
  /** Per viewer, since likes and follows differ; `undefined` is a signed-out visitor. */
  latest: (viewerId?: string) => ['latest', viewerId ?? 'guest'] as const,
  post: (postId: string) => ['posts', postId] as const,
  userPosts: (userId: string) => ['users', userId, 'posts'] as const,
  follows: (userId: string, kind: FollowListKind) => ['users', userId, kind] as const,
  user: (userId: string) => ['users', userId] as const,
  comments: (postId: string) => ['posts', postId, 'comments'] as const,
  replies: (commentId: string) => ['comments', commentId, 'replies'] as const,
};

export const PROFILES_QUERY_KEY = ['profiles'] as const;
