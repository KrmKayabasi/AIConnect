/** React Query keys for content and user recommendations (WBS-9.4). */
export const recommendationKeys = {
  all: ['recommendations'] as const,
  content: (limit?: number) => ['recommendations', 'content', limit ?? null] as const,
  users: (limit?: number) => ['recommendations', 'users', limit ?? null] as const,
};
