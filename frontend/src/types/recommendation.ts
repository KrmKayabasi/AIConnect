import type { ArticleSummary } from '@/types/article';
import type { UserSummary } from '@/types/feed';
import type { IssueSummary } from '@/types/issue';

export interface ArticleRecommendation extends ArticleSummary {
  type: 'article';
}

export interface IssueRecommendation extends IssueSummary {
  type: 'issue';
}

export type ContentRecommendation = ArticleRecommendation | IssueRecommendation;

export interface UserRecommendationList {
  items: UserSummary[];
}

export interface RecommendContentParams {
  cursor?: string;
  limit?: number;
}

export interface RecommendUsersParams {
  limit?: number;
}
