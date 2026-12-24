import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import { formatTimestampUtc } from '@shared/utils/date';
import type { CursorPage } from '@/types/api';
import type { IssueListStatus, IssueReplyResponse } from '@/types/issue';

export function issuePath(issueId: string): string {
  return `/issues/${encodeURIComponent(issueId)}`;
}

export function issueEditPath(issueId: string): string {
  return `/issues/${encodeURIComponent(issueId)}/edit`;
}

/** The issues list opens on the open issues, so only another choice goes in the URL. */
export function issueListFilterPath(filters: {
  tagId?: string | null;
  status?: IssueListStatus;
}): string {
  const params = new URLSearchParams();
  if (filters.tagId) {
    params.set('tag', filters.tagId);
  }
  if (filters.status && filters.status !== 'open') {
    params.set('status', filters.status);
  }
  const qs = params.toString();
  return qs ? `/issues?${qs}` : '/issues';
}

/** Reads `?status=`; no value or an unknown one means open. */
export function readIssueListStatus(value: string | null): IssueListStatus {
  return value === 'closed' || value === 'all' ? value : 'open';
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

export function formatIssueEditedTooltip(editedAt: string | null | undefined): string | undefined {
  return editedAt ? `Edited ${formatTimestampUtc(editedAt)}` : undefined;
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
