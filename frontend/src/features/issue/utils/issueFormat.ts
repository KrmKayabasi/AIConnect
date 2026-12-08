import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import { formatDate } from '@shared/utils/date';
import type { CursorPage } from '@/types/api';
import type { IssueReplyResponse, IssueStatus } from '@/types/issue';

export function issuePath(issueId: string): string {
  return `/issues/${encodeURIComponent(issueId)}`;
}

export function issueEditPath(issueId: string): string {
  return `/issues/${encodeURIComponent(issueId)}/edit`;
}

export function issueListFilterPath(filters: {
  tagId?: string | null;
  status?: IssueStatus | null;
}): string {
  const params = new URLSearchParams();
  if (filters.tagId) {
    params.set('tag', filters.tagId);
  }
  if (filters.status) {
    params.set('status', filters.status);
  }
  const qs = params.toString();
  return qs ? `/issues?${qs}` : '/issues';
}

export function authorProfilePath(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

/** Flatten and deduplicate paginated items across cursor pages by ID. */
export function dedupeById<T extends { id: string }>(
  data: InfiniteData<CursorPage<T>> | undefined,
): T[] {
  if (!data) {
    return [];
  }
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const page of data.pages) {
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        unique.push(item);
      }
    }
  }
  return unique;
}

/** Check whether `itemId` still exists in an infinite-query cache (e.g. anonymized `[deleted]`). */
export function hasItemInInfiniteCache<T extends { id: string }>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  itemId: string,
): boolean {
  const data = queryClient.getQueryData<InfiniteData<CursorPage<T>>>(queryKey);
  if (!data) {
    return false;
  }
  return data.pages.some((page) => page.items.some((item) => item.id === itemId));
}

export function formatIssueDate(isoDate: string): string {
  return formatDate(isoDate);
}

export function formatIssueTimestamp(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(parsed);
}

export function formatIssueEditedTooltip(editedAt: string | null | undefined): string | undefined {
  return editedAt ? `Edited ${formatIssueTimestamp(editedAt)}` : undefined;
}

export function formatCountLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function isReplyDeleted(reply: Pick<IssueReplyResponse, 'deleted_at' | 'body'>): boolean {
  return reply.deleted_at !== null || reply.body === null;
}

/** Translate API errors into clear, field-aware user feedback (NFR-17). */
export function formatIssueError(
  caught: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (!(caught instanceof ApiError)) {
    return fallback;
  }
  if (caught.status === 0) {
    return 'We could not reach AI Connect. Your changes are kept; try again.';
  }
  if (caught.status === 401) {
    return 'Your session expired. Sign in again to continue.';
  }
  if (caught.status === 403) {
    return caught.detail || 'You do not have permission to perform this action.';
  }
  if (caught.status === 404) {
    return caught.detail || 'This issue or discussion item is no longer available.';
  }
  if (caught.status === 409) {
    return caught.detail || 'This issue is closed and can no longer be modified.';
  }
  if (caught.status === 422) {
    const fieldMessage = Object.values(caught.fieldErrors)[0];
    return fieldMessage || caught.detail || 'Check your input and try again.';
  }
  if (caught.status === 429) {
    if (caught.retryAfterSeconds && caught.retryAfterSeconds > 0) {
      const minutes = Math.max(1, Math.ceil(caught.retryAfterSeconds / 60));
      return `Too many requests. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
    }
    return caught.detail || 'Too many requests. Please wait a moment and try again.';
  }
  if (caught.status === 503) {
    return 'The issue service is temporarily unavailable. Please try again.';
  }
  if (caught.status >= 500) {
    return fallback;
  }
  return caught.detail || fallback;
}
