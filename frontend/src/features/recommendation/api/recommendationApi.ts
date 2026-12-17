import { apiFetch } from '@shared/api/client';
import type { CursorPage } from '@/types/api';
import type {
  ContentRecommendation,
  RecommendContentParams,
  RecommendUsersParams,
  UserRecommendationList,
} from '@/types/recommendation';

function buildContentQuery(params?: RecommendContentParams): string {
  if (!params) {
    return '';
  }
  const search = new URLSearchParams();
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function buildUsersQuery(params?: RecommendUsersParams): string {
  if (!params || params.limit === undefined) {
    return '';
  }
  const search = new URLSearchParams();
  search.set('limit', String(params.limit));
  return `?${search.toString()}`;
}

/** Recommended articles and issues ("Suggested for you", FR-54, FR-56). */
export async function getContentRecommendations(
  params?: RecommendContentParams,
): Promise<CursorPage<ContentRecommendation>> {
  return apiFetch<CursorPage<ContentRecommendation>>(
    `/recommendations/content${buildContentQuery(params)}`,
  );
}

/** Recommended members to follow ("Who to follow", FR-55, FR-56). */
export async function getUserRecommendations(
  params?: RecommendUsersParams,
): Promise<UserRecommendationList> {
  return apiFetch<UserRecommendationList>(`/recommendations/users${buildUsersQuery(params)}`);
}
