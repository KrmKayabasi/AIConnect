import type { AIRequestKind, AIRequestStatus, AISuggestionStatus } from '@/types/ai';

export interface AIRequestListFilters {
  status?: AIRequestStatus | null;
  kind?: AIRequestKind | null;
}

export interface AISuggestionListFilters {
  status?: AISuggestionStatus;
  requestId?: string | null;
  forPostId?: string | null;
  forNewPost?: boolean;
}

/** React Query keys for AI notice, async requests, and suggestion review. */
export const aiKeys = {
  all: ['ai'] as const,
  notice: () => ['ai', 'notice'] as const,
  requests: () => ['ai', 'requests'] as const,
  requestList: (filters?: AIRequestListFilters) =>
    ['ai', 'requests', 'list', filters?.status ?? null, filters?.kind ?? null] as const,
  request: (requestId: string) => ['ai', 'requests', 'detail', requestId] as const,
  suggestions: () => ['ai', 'suggestions'] as const,
  suggestionList: (filters?: AISuggestionListFilters) =>
    [
      'ai',
      'suggestions',
      'list',
      filters?.status ?? 'pending',
      filters?.requestId ?? null,
      filters?.forPostId ?? null,
      Boolean(filters?.forNewPost),
    ] as const,
  suggestion: (suggestionId: string) => ['ai', 'suggestions', 'detail', suggestionId] as const,
};
