import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import type { FollowListKind } from '@/types/feed';
import {
  getFeed,
  getPost,
  listComments,
  listFollows,
  listReplies,
  listUserPosts,
} from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';

const PAGE_SIZE = 20;

/**
 * 404/403 are final (missing/forbidden resources should not be retried).
 * Honors `defaultOptions.queries.retry === false` in tests so error states settle without backoff.
 */
function useRetryUnlessNotFound() {
  const queryClient = useQueryClient();
  const defaultRetry = queryClient.getDefaultOptions().queries?.retry;
  return (failureCount: number, error: unknown): boolean => {
    if (defaultRetry === false || defaultRetry === 0) {
      return false;
    }
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return false;
    }
    return failureCount < 1;
  };
}

export function useHomeFeed(enabled = true, pageSize = PAGE_SIZE) {
  const retry = useRetryUnlessNotFound();
  return useInfiniteQuery({
    queryKey: feedKeys.feed,
    queryFn: ({ pageParam, signal }) => getFeed({ cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled,
    staleTime: 0,
    retry,
  });
}

export function usePost(postId: string | undefined) {
  const retry = useRetryUnlessNotFound();
  return useQuery({
    queryKey: feedKeys.post(postId ?? ''),
    queryFn: ({ signal }) => getPost(postId as string, signal),
    enabled: Boolean(postId),
    retry,
  });
}

export function useUserPosts(userId: string | undefined, pageSize = PAGE_SIZE) {
  const retry = useRetryUnlessNotFound();
  return useInfiniteQuery({
    queryKey: [...feedKeys.userPosts(userId ?? ''), pageSize],
    queryFn: ({ pageParam, signal }) =>
      listUserPosts(userId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(userId),
    retry,
  });
}

export function useFollowList(userId: string | undefined, kind: FollowListKind) {
  const retry = useRetryUnlessNotFound();
  return useInfiniteQuery({
    queryKey: feedKeys.follows(userId ?? '', kind),
    queryFn: ({ pageParam, signal }) =>
      listFollows(userId as string, kind, { cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(userId),
    retry,
  });
}

export function usePostComments(postId: string | undefined, enabled = true) {
  const retry = useRetryUnlessNotFound();
  return useInfiniteQuery({
    queryKey: feedKeys.comments(postId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listComments(postId as string, { cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(postId) && enabled,
    retry,
  });
}

export function useCommentReplies(commentId: string | undefined, enabled = false) {
  const retry = useRetryUnlessNotFound();
  return useInfiniteQuery({
    queryKey: feedKeys.replies(commentId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listReplies(commentId as string, { cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(commentId) && enabled,
    retry,
  });
}
