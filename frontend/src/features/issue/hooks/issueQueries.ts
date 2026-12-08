import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ISSUE_PAGE_SIZE } from '@/config/issues';
import { useTags } from '@features/account';
import {
  getIssue,
  listChildReplies,
  listIssues,
  listReplies,
  listSolutions,
  listUserIssues,
} from '../api/issueApi';
import { issueKeys, type IssueListFilters } from '../api/queryKeys';

/** Paginated issues list with optional tag and status filters (FR-40). */
export function useIssues(filters: IssueListFilters, pageSize = ISSUE_PAGE_SIZE) {
  const tagId = filters.tagId ?? null;
  const status = filters.status ?? null;
  return useInfiniteQuery({
    queryKey: issueKeys.list({ tagId, status }),
    queryFn: ({ pageParam, signal }) =>
      listIssues(
        {
          tag_id: tagId,
          status,
          cursor: pageParam,
          limit: pageSize,
        },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    staleTime: 0,
  });
}

/** Paginated issues opened by a specific user (FR-05, FR-31). */
export function useUserIssues(userId: string | undefined, pageSize = ISSUE_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: issueKeys.userIssues(userId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listUserIssues(userId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(userId),
  });
}

/** Single issue detail query (FR-31). */
export function useIssue(issueId: string | undefined) {
  return useQuery({
    queryKey: issueKeys.detail(issueId ?? ''),
    queryFn: ({ signal }) => getIssue(issueId as string, signal),
    enabled: Boolean(issueId),
  });
}

/** Paginated proposed solutions for an issue, newest first (FR-31, FR-33). */
export function useIssueSolutions(issueId: string | undefined, pageSize = ISSUE_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: issueKeys.solutions(issueId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listSolutions(issueId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(issueId),
  });
}

/** Paginated root replies for an issue, newest first (FR-31, FR-32). */
export function useIssueReplies(issueId: string | undefined, pageSize = ISSUE_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: issueKeys.replies(issueId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listReplies(issueId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(issueId),
  });
}

/** Paginated child replies for a parent reply, oldest first (FR-31, FR-32, FR-38). */
export function useIssueChildReplies(
  replyId: string | undefined,
  enabled = false,
  pageSize = ISSUE_PAGE_SIZE,
) {
  return useInfiniteQuery({
    queryKey: issueKeys.childReplies(replyId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listChildReplies(replyId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(replyId) && enabled,
  });
}

/** Shared alphabetical tag taxonomy (`['tags']` cache key shared with articles and profile). */
export function useIssueTags(enabled = true) {
  return useTags(enabled);
}
