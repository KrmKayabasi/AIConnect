import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ARTICLE_PAGE_SIZE } from '@/config/articles';
import {
  getArticle,
  listArticles,
  listTags,
  listTopics,
  listUserArticles,
} from '../api/articleApi';
import { articleKeys, type ArticleListFilters } from '../api/queryKeys';

/** Paginated published articles list with topic & tag intersection filters (FR-27). */
export function useArticles(filters: ArticleListFilters, pageSize = ARTICLE_PAGE_SIZE) {
  const topicId = filters.topicId ?? null;
  const tagId = filters.tagId ?? null;
  return useInfiniteQuery({
    queryKey: articleKeys.list({ topicId, tagId }),
    queryFn: ({ pageParam, signal }) =>
      listArticles(
        {
          topic_id: topicId,
          tag_id: tagId,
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

/** Single article detail query (FR-26). */
export function useArticle(articleId: string | undefined) {
  return useQuery({
    queryKey: articleKeys.detail(articleId ?? ''),
    queryFn: ({ signal }) => getArticle(articleId as string, signal),
    enabled: Boolean(articleId),
  });
}

/** Paginated articles authored by a specific user (FR-05). */
export function useUserArticles(userId: string | undefined, pageSize = ARTICLE_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: articleKeys.userArticles(userId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      listUserArticles(userId as string, { cursor: pageParam, limit: pageSize }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(userId),
  });
}

/** Full sorted topic list (FR-27, FR-28). */
export function useTopics(enabled = true) {
  return useQuery({
    queryKey: articleKeys.topics,
    queryFn: ({ signal }) => listTopics(signal),
    enabled,
  });
}

/** Full sorted tag list, sharing `['tags']` cache key with profile interests (FR-27, FR-29). */
export function useArticleTags(enabled = true) {
  return useQuery({
    queryKey: articleKeys.tags,
    queryFn: ({ signal }) => listTags(signal),
    enabled,
  });
}
