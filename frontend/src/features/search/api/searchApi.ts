import { apiFetch } from '@shared/api/client';
import type { Page, SearchHit, SearchRequestParams } from '@/types/search';

function buildSearchQuery(params: SearchRequestParams): string {
  const search = new URLSearchParams();
  search.set('q', params.q);
  if (params.type) {
    search.set('type', params.type);
  }
  if (params.tagId) {
    search.set('tag_id', params.tagId);
  }
  search.set('page', String(params.page));
  search.set('size', String(params.size));
  return `?${search.toString()}`;
}

/**
 * One page of keyword hits by relevance, then newest first (FR-51, FR-52).
 * Rejects with `ApiError` 503 `service_unavailable` while Elasticsearch is down (NFR-22).
 */
export async function searchContent(
  params: SearchRequestParams,
  signal?: AbortSignal,
): Promise<Page<SearchHit>> {
  return apiFetch<Page<SearchHit>>(`/search${buildSearchQuery(params)}`, { signal });
}
