/**
 * Search limits mirroring `backend/app/core/config.py` (SEARCH_*) and
 * `backend/app/modules/search/indices.py`. Keep both in sync.
 */

/** Longest keyword, counted in characters after trimming (`SEARCH_QUERY_MAX_LENGTH`). */
export const SEARCH_QUERY_MAX_LENGTH = 200;

/** Hits per page; the API accepts 1–50. */
export const SEARCH_PAGE_SIZE = 20;

/** `page × size` may not exceed this (`SEARCH_MAX_RESULT_WINDOW`), or the API returns 422. */
export const SEARCH_MAX_RESULT_WINDOW = 1000;

/** The values of the `type` query parameter, in tab order. */
export const SEARCH_TYPES = ['post', 'article', 'issue', 'community', 'user'] as const;

/** The only types a tag filter applies to (`TAGGED_TYPES`); a tag with another type is a 422. */
export const SEARCH_TAGGED_TYPES = ['article', 'issue'] as const;

export const SEARCH_LIMITS = {
  queryMaxLength: SEARCH_QUERY_MAX_LENGTH,
  pageSize: SEARCH_PAGE_SIZE,
  maxResultWindow: SEARCH_MAX_RESULT_WINDOW,
} as const;
