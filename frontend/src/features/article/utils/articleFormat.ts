import type { MediaResponse } from '@/types/feed';
import { formatTimestampUtc } from '@shared/utils/date';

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

export function formatArticleEditedTooltip(
  editedAt: string | null | undefined,
): string | undefined {
  if (!editedAt) {
    return undefined;
  }
  return `Edited ${formatTimestampUtc(editedAt)}`;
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

/** Image target in the text to the time-limited address the API sent for it. */
export function articleImageUrls(media: readonly MediaResponse[] = []): Record<string, string> {
  return Object.fromEntries(media.map((item) => [`media:${item.id}`, item.url]));
}

/** First image and opening words of a draft, close to what the API puts in lists. */
export function draftCard(
  markdown: string,
  imageUrls: Readonly<Record<string, string>>,
): { cover: string | null; excerpt: string } {
  const prose = markdown.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const targets = Array.from(prose.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g), (match) => match[1]);
  const covers = targets.map((target) =>
    /^https?:\/\//i.test(target) ? target : imageUrls[target.toLowerCase()],
  );
  const text = markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|[-*+>]|\d+\.)\s+/gm, '')
    .replace(/[*_`|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    cover: covers.find(Boolean) ?? null,
    excerpt: text.length > 160 ? `${text.slice(0, 160).replace(/[\s.,;:]+\S*$/, '')}…` : text,
  };
}
