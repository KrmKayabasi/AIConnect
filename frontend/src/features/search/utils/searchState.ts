import { SEARCH_QUERY_MAX_LENGTH, SEARCH_TAGGED_TYPES, SEARCH_TYPES } from '@/config/search';
import type { SearchHit, SearchQuery, SearchType } from '@/types/search';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Length as the backend counts it: Unicode code points of the trimmed text. */
export function queryLength(text: string): number {
  return Array.from(text.trim()).length;
}

/** The problem with a keyword, matching the backend's 422 messages, or null when valid. */
export function validateQuery(text: string): string | null {
  if (!text.trim()) {
    return 'Enter a keyword to search for.';
  }
  if (queryLength(text) > SEARCH_QUERY_MAX_LENGTH) {
    return `Use at most ${SEARCH_QUERY_MAX_LENGTH} characters.`;
  }
  return null;
}

export function isSearchType(value: string | null): value is SearchType {
  return value !== null && (SEARCH_TYPES as readonly string[]).includes(value);
}

/** Whether the tag filter applies: All (no type), articles and issues. */
export function typeAllowsTag(type: SearchType | null): boolean {
  return type === null || (SEARCH_TAGGED_TYPES as readonly string[]).includes(type);
}

export interface SearchUrlState {
  /** The trimmed keyword from the URL; may be blank or too long. */
  q: string;
  type: SearchType | null;
  tagId: string | null;
  /** What to send, or null when the keyword is blank or too long. */
  query: SearchQuery | null;
  queryError: string | null;
}

/**
 * Reads `/search?q=…&type=…&tag=…`. An unknown type means All; a malformed tag, or a tag
 * with a type it does not apply to, is ignored, so the page never sends a request the API
 * rejects with 422.
 */
export function readSearchUrl(params: URLSearchParams): SearchUrlState {
  const q = (params.get('q') ?? '').trim();
  const rawType = params.get('type');
  const type = isSearchType(rawType) ? rawType : null;
  const rawTag = params.get('tag')?.trim() ?? '';
  const tagId = rawTag && UUID_PATTERN.test(rawTag) && typeAllowsTag(type) ? rawTag : null;
  const queryError = q ? validateQuery(q) : null;
  const query = q && !queryError ? { q, type, tagId } : null;
  return { q, type, tagId, query, queryError };
}

/** The URL search string for a state; empty values are left out. */
export function buildSearchUrl(state: {
  q: string;
  type: SearchType | null;
  tagId: string | null;
}) {
  const next = new URLSearchParams();
  if (state.q) {
    next.set('q', state.q);
  }
  if (state.type) {
    next.set('type', state.type);
  }
  if (state.tagId && typeAllowsTag(state.type)) {
    next.set('tag', state.tagId);
  }
  return next;
}

/** The page a hit opens. */
export function searchHitPath(hit: SearchHit): string {
  const id = encodeURIComponent(hit.id);
  switch (hit.type) {
    case 'post':
      return `/posts/${id}`;
    case 'article':
      return `/articles/${id}`;
    case 'issue':
      return `/issues/${id}`;
    case 'community':
      return `/communities/${id}`;
    case 'user':
      return `/u/${encodeURIComponent(hit.username ?? '')}`;
  }
}

export const SEARCH_TYPE_LABELS: Record<SearchType, string> = {
  post: 'Post',
  article: 'Article',
  issue: 'Issue',
  community: 'Community',
  user: 'Person',
};

const RESULT_NOUNS: Record<SearchType | 'all', [string, string]> = {
  all: ['result', 'results'],
  post: ['post', 'posts'],
  article: ['article', 'articles'],
  issue: ['issue', 'issues'],
  community: ['community', 'communities'],
  user: ['person', 'people'],
};

/** What `count` hits of a type are called: "1 issue", "3 people"; `null` (All) says results. */
export function resultNoun(type: SearchType | null, count: number): string {
  return RESULT_NOUNS[type ?? 'all'][count === 1 ? 0 : 1];
}

/** The field whose whole value is the hit's title, highlighted whole by the backend. */
export const SEARCH_TITLE_FIELDS: Record<SearchType, string> = {
  post: 'body',
  article: 'title',
  issue: 'title',
  community: 'name',
  user: 'display_name',
};

/** Unique hits across pages: the index can shift between two pages. */
export function dedupeHits(pages: readonly { items: SearchHit[] }[] | undefined): SearchHit[] {
  if (!pages) {
    return [];
  }
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  for (const page of pages) {
    for (const hit of page.items) {
      const key = `${hit.type}:${hit.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        hits.push(hit);
      }
    }
  }
  return hits;
}

/** Type tabs in board order; `null` is All. */
export interface SearchTabItem {
  type: SearchType | null;
  label: string;
}

export const SEARCH_TABS: readonly SearchTabItem[] = [
  { type: null, label: 'All' },
  { type: 'post', label: 'Posts' },
  { type: 'article', label: 'Articles' },
  { type: 'issue', label: 'Issues' },
  { type: 'community', label: 'Communities' },
  { type: 'user', label: 'People' },
];

export function searchTabId(type: SearchType | null): string {
  return `search-tab-${type ?? 'all'}`;
}
