import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import {
  RECOMMENDATION_CONTENT_PAGE_SIZE,
  RECOMMENDATION_USERS_PAGE_SIZE,
  RECOMMENDATION_WIDGET_SIZE,
} from '@/config/recommendations';
import type { CursorPage } from '@/types/api';
import type { ContentRecommendation, UserRecommendationList } from '@/types/recommendation';
import { recommendationKeys } from '../api/queryKeys';
import { getContentRecommendations, getUserRecommendations } from '../api/recommendationApi';

/** First page of "Suggested for you" items for the home page widget. */
export function useContentRecommendationsWidget(
  enabled = true,
  limit = RECOMMENDATION_WIDGET_SIZE,
) {
  return useQuery<CursorPage<ContentRecommendation>>({
    queryKey: recommendationKeys.content(limit),
    queryFn: () => getContentRecommendations({ limit }),
    enabled,
  });
}

/** Full cursor-paginated "Suggested for you" list for `/recommendations`. */
export function useInfiniteContentRecommendations(
  enabled = true,
  limit = RECOMMENDATION_CONTENT_PAGE_SIZE,
) {
  return useInfiniteQuery<CursorPage<ContentRecommendation>>({
    queryKey: recommendationKeys.content(limit),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      getContentRecommendations({
        cursor: typeof pageParam === 'string' ? pageParam : undefined,
        limit,
      }),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled,
  });
}

/** Bounded "Who to follow" list for the home widget or `/recommendations`. */
export function useUserRecommendations(enabled = true, limit = RECOMMENDATION_USERS_PAGE_SIZE) {
  return useQuery<UserRecommendationList>({
    queryKey: recommendationKeys.users(limit),
    queryFn: () => getUserRecommendations({ limit }),
    enabled,
  });
}

/** Remove a newly followed member from every cached "Who to follow" list immediately. */
export function removeRecommendedUserFromCaches(queryClient: QueryClient, userId: string): void {
  queryClient.setQueriesData<UserRecommendationList>(
    { queryKey: ['recommendations', 'users'] },
    (current) =>
      current ? { items: current.items.filter((member) => member.id !== userId) } : current,
  );
}
