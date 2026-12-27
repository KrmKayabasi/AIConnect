import type { SEARCH_TYPES } from '@/config/search';
import type { IssueStatus } from './issue';

/** One searchable entity type, as the `type` query parameter and `SearchHit.type` spell it. */
export type SearchType = (typeof SEARCH_TYPES)[number];

/** A run of plain text; `match` is true where it matched the keyword. Never markup (NFR-04). */
export interface SearchHighlightSegment {
  text: string;
  match: boolean;
}

/** One matched fragment of one field of a hit. */
export interface SearchHighlight {
  field: string;
  segments: SearchHighlightSegment[];
}

/** Public author summary on post, article and issue hits. */
export interface SearchAuthor {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

/** One search result (FR-51). `username` is set for user hits only, `status` for issues only. */
export interface SearchHit {
  type: SearchType;
  id: string;
  title_or_excerpt: string;
  author: SearchAuthor | null;
  username: string | null;
  status: IssueStatus | null;
  created_at: string;
  highlights: SearchHighlight[];
}

/** Page-number envelope used by search (`Page[T]`). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

/** What the page asks for; `q` is already trimmed and within the length limit. */
export interface SearchQuery {
  q: string;
  type: SearchType | null;
  tagId: string | null;
}

export interface SearchRequestParams extends SearchQuery {
  page: number;
  size: number;
}
