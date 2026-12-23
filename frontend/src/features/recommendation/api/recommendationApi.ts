import { apiFetch } from '@shared/api/client';
import { buildQuery } from '@shared/api/query';
import type { CursorPage } from '@/types/api';
import type {
  ContentRecommendation,
  RecommendContentParams,
  RecommendUsersParams,
  UserRecommendationList,
} from '@/types/recommendation';

/** Recommended articles and issues ("Suggested for you", FR-54, FR-56). */
export async function getContentRecommendations(
  params?: RecommendContentParams,
): Promise<CursorPage<ContentRecommendation>> {
  return apiFetch<CursorPage<ContentRecommendation>>(
    `/recommendations/content${buildQuery(params)}`,
  );
}

/** Recommended members to follow ("Who to follow", FR-55, FR-56). */
export async function getUserRecommendations(
  params?: RecommendUsersParams,
): Promise<UserRecommendationList> {
  return apiFetch<UserRecommendationList>(`/recommendations/users${buildQuery(params)}`);
}
