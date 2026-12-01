import { useEffect, useState } from 'react';
import type { InfiniteData } from '@tanstack/react-query';
import { formatDate } from '@shared/utils/date';
import type { CursorPage } from '@/types/api';
import type { ArticleSummary } from '@/types/article';

export function articlePath(articleId: string): string {
  return `/articles/${encodeURIComponent(articleId)}`;
}

export function articleEditPath(articleId: string): string {
  return `/articles/${encodeURIComponent(articleId)}/edit`;
}

export function articleListFilterPath(filters: {
  topicId?: string | null;
  tagId?: string | null;
}): string {
  const params = new URLSearchParams();
  if (filters.topicId) {
    params.set('topic', filters.topicId);
  }
  if (filters.tagId) {
    params.set('tag', filters.tagId);
  }
  const qs = params.toString();
  return qs ? `/articles?${qs}` : '/articles';
}

export function authorProfilePath(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

/** Flatten paginated article results while deduplicating items across cursor pages by ID. */
export function dedupeArticles(
  data: InfiniteData<CursorPage<ArticleSummary>> | undefined,
): ArticleSummary[] {
  if (!data) {
    return [];
  }
  const seen = new Set<string>();
  const unique: ArticleSummary[] = [];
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

export function formatArticleTimestamp(isoDate: string): string {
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

export function formatArticlePublishedDate(isoDate: string): string {
  return formatDate(isoDate);
}

export function formatArticleEditedTooltip(
  editedAt: string | null | undefined,
): string | undefined {
  if (!editedAt) {
    return undefined;
  }
  return `Edited ${formatArticleTimestamp(editedAt)}`;
}

/** Subscribe to a CSS media query safely in both browser and jsdom environments. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mediaQuery = window.matchMedia(query);
    setMatches(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setMatches(event.matches);
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, [query]);

  return matches;
}
