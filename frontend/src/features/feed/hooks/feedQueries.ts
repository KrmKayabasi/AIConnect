import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FollowListKind, PostResponse } from '@/types/feed';
import {
  getLatestFeed,
  getFeed,
  getPost,
  listComments,
  listFollows,
  listReplies,
  listUserPosts,
} from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { findCachedPost } from '../utils/cacheHelpers';

const PAGE_SIZE = 20;

export function useHomeFeed(enabled = true, pageSize = PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: feedKeys.feed,
    queryFn: ({ pageParam, signal }) => getFeed({ cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled,
  });
}

export function useLatestFeed(viewerId: string | undefined, enabled = true) {
  return useInfiniteQuery({
    queryKey: feedKeys.latest(viewerId),
    queryFn: ({ pageParam, signal }) =>
      getLatestFeed({ cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled,
  });
}

export interface UsePostOptions {
  /**
   * Show the copy from a feed the reader came from while the post itself loads. Leave it off
   * where the text is edited: a form must start from the current version.
   */
  showCached?: boolean;
}

export function usePost(postId: string | undefined, { showCached = false }: UsePostOptions = {}) {
  const queryClient = useQueryClient();
  return useQuery<PostResponse>({
    queryKey: feedKeys.post(postId ?? ''),
    queryFn: ({ signal }) => getPost(postId as string, signal),
    enabled: Boolean(postId),
    placeholderData: showCached && postId ? () => findCachedPost(queryClient, postId) : undefined,
  });
}

export function useUserPosts(userId: string | undefined, pageSize = PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: [...feedKeys.userPosts(userId ?? ''), pageSize],
    queryFn: ({ pageParam, signal }) =>
      listUserPosts(userId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(userId),
  });
}

export function useFollowList(userId: string | undefined, kind: FollowListKind) {
  return useInfiniteQuery({
    queryKey: feedKeys.follows(userId ?? '', kind),
    queryFn: ({ pageParam, signal }) =>
      listFollows(userId as string, kind, { cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(userId),
  });
}

export function usePostComments(postId: string | undefined, enabled = true) {
  return useInfiniteQuery({
    queryKey: feedKeys.comments(postId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listComments(postId as string, { cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(postId) && enabled,
  });
}

export function useCommentReplies(commentId: string | undefined, enabled = false) {
  return useInfiniteQuery({
    queryKey: feedKeys.replies(commentId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listReplies(commentId as string, { cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(commentId) && enabled,
  });
}
