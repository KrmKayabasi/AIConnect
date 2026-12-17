import { useInfiniteQuery } from '@tanstack/react-query';
import { SEARCH_MAX_RESULT_WINDOW, SEARCH_PAGE_SIZE } from '@/config/search';
import { ApiError } from '@shared/api/client';
import type { Page, SearchHit, SearchQuery } from '@/types/search';
import { searchContent } from '../api/searchApi';
import { searchKeys } from '../api/queryKeys';

const IDLE_QUERY: SearchQuery = { q: '', type: null, tagId: null };

/**
 * The page after `lastPage`, or undefined on the last page. Paging also stops at the
 * result window, because the API answers 422 past it.
 */
export function nextSearchPage(lastPage: Page<SearchHit>): number | undefined {
  if (lastPage.page * lastPage.size >= lastPage.total) {
    return undefined;
  }
  const next = lastPage.page + 1;
  return next * lastPage.size <= SEARCH_MAX_RESULT_WINDOW ? next : undefined;
}

/** True when search answered 503: Elasticsearch is down or too slow (NFR-22). */
export function isSearchUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503;
}

/**
 * The page shows "Search unavailable" with Retry at once instead of retrying a 503 behind a
 * skeleton; other transient failures are retried once, as elsewhere in the app.
 */
function retrySearch(failureCount: number, error: unknown): boolean {
  if (isSearchUnavailable(error)) {
    return false;
  }
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }
  return failureCount < 1;
}

/**
 * Keyword search with Load more (FR-51, FR-52). Pass null before the first search: nothing
 * is fetched. Each query, type and tag has its own key, so a change starts from page 1.
 */
export function useSearch(query: SearchQuery | null, pageSize = SEARCH_PAGE_SIZE) {
  const active = query ?? IDLE_QUERY;
  return useInfiniteQuery({
    queryKey: searchKeys.results(active),
    queryFn: ({ pageParam, signal }) =>
      searchContent({ ...active, page: pageParam, size: pageSize }, signal),
    initialPageParam: 1,
    getNextPageParam: nextSearchPage,
    enabled: query !== null,
    retry: retrySearch,
  });
}
