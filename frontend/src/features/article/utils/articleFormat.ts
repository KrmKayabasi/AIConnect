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

/** Minutes to read `markdown` at 220 words a minute, at least 1. */
export function readingMinutes(markdown: string): number {
  const words = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return Math.max(1, Math.round(words / 220));
}

/** A URL-safe id for a heading, e.g. "Where the detail goes" → "where-the-detail-goes". */
export function headingSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}
