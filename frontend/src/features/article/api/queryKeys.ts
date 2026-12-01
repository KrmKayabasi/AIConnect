export interface ArticleListFilters {
  topicId?: string | null;
  tagId?: string | null;
}

/**
 * React Query keys for articles and taxonomy.
 * `tags` matches `@features/account`'s `tagsQueryKey` (`['tags']`) so profile
 * and article tag pickers share one synchronized cache.
 */
export const articleKeys = {
  all: ['articles'] as const,
  lists: () => ['articles', 'list'] as const,
  list: (filters: ArticleListFilters) =>
    ['articles', 'list', filters.topicId ?? null, filters.tagId ?? null] as const,
  detail: (articleId: string) => ['articles', 'detail', articleId] as const,
  userArticles: (userId: string) => ['users', userId, 'articles'] as const,
  topics: ['topics'] as const,
  tags: ['tags'] as const,
};
