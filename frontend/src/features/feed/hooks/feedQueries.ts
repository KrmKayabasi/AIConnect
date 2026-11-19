import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import type { FollowListKind } from '@/types/feed';
import { getPost, listFollows, listUserPosts } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';

const PAGE_SIZE = 20;

/** 404s are final: a deleted or missing post should not be retried. */
function retryUnlessNotFound(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
    return false;
  }
  return failureCount < 1;
}

export function usePost(postId: string | undefined) {
  return useQuery({
    queryKey: feedKeys.post(postId ?? ''),
    queryFn: ({ signal }) => getPost(postId as string, signal),
    enabled: Boolean(postId),
    retry: retryUnlessNotFound,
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
    retry: retryUnlessNotFound,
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
    retry: retryUnlessNotFound,
  });
}
