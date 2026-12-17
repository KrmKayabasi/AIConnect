import type { SearchQuery } from '@/types/search';

/** React Query keys for search. A new query, type or tag is a new key, so paging restarts. */
export const searchKeys = {
  all: ['search'] as const,
  results: (query: SearchQuery) =>
    ['search', 'results', query.q, query.type ?? null, query.tagId ?? null] as const,
};
