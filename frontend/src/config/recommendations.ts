/**
 * Recommendation widget and page limits (WBS-9.4).
 * Backend `GET /recommendations/content` and `GET /recommendations/users` accept `limit` in 1..50.
 */
export const RECOMMENDATION_WIDGET_SIZE = 3;
export const RECOMMENDATION_CONTENT_PAGE_SIZE = 20;
export const RECOMMENDATION_USERS_PAGE_SIZE = 20;

export const RECOMMENDATION_LIMITS = {
  widgetSize: RECOMMENDATION_WIDGET_SIZE,
  contentPageSize: RECOMMENDATION_CONTENT_PAGE_SIZE,
  usersPageSize: RECOMMENDATION_USERS_PAGE_SIZE,
} as const;
