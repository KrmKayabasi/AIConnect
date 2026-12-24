import { useState, useRef, useEffect } from 'react';
import { QuickLook } from './QuickLook';
import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import { formatDate } from '@shared/utils/date';
import type { SearchHighlight, SearchHit } from '@/types/search';
import { SEARCH_TITLE_FIELDS, SEARCH_TYPE_LABELS, searchHitPath } from '../utils/searchState';
import { HighlightedText } from './HighlightedText';

export interface SearchResultCardProps {
  hit: SearchHit;
}

export function SearchResultSkeleton() {
  return (
    <div className="aic-card aic-skeleton-card" aria-hidden="true">
      <span className="aic-skeleton mb-3" style={{ width: '120px' }} />
      <span className="aic-skeleton mb-2" style={{ width: '70%', height: '1rem' }} />
      <span className="aic-skeleton mb-3" style={{ width: '92%' }} />
      <div className="d-flex align-items-center gap-2">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '140px' }} />
      </div>
    </div>
  );
}

function TitleContent({
  hit,
  titleHighlights,
}: {
  hit: SearchHit;
  titleHighlights: SearchHighlight[];
}) {
  if (titleHighlights.length === 0) {
    return <>{hit.title_or_excerpt}</>;
  }
  // A post has no title: its matching body fragments stand in for the excerpt.
  return (
    <>
      {titleHighlights.map((highlight, index) => (
        <span key={index}>
          {index > 0 ? ' … ' : null}
          <HighlightedText segments={highlight.segments} />
        </span>
      ))}
    </>
  );
}

/**
 * One search hit (board 20): type, title or excerpt with highlighted matches, author and
 * date. The whole card opens the hit's page.
 */
export function SearchResultCard({ hit }: SearchResultCardProps) {
  const titleField = SEARCH_TITLE_FIELDS[hit.type];
  const [peek, show] = useState<'pinned' | 'hover' | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const titleHighlights = hit.highlights.filter((highlight) => highlight.field === titleField);
  const usernameHighlight = hit.highlights.find((highlight) => highlight.field === 'username');
  const snippets = hit.highlights.filter(
    (highlight) => highlight.field !== titleField && highlight.field !== 'username',
  );
  const label = SEARCH_TYPE_LABELS[hit.type];
  const date = formatDate(hit.created_at);
  const authorName = hit.author ? hit.author.display_name || hit.author.username : null;

  return (
    <article
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse' && window.innerWidth >= 1200)
          timer.current = window.setTimeout(() => show((p) => p ?? 'hover'), 460);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current);
        show((p) => (p === 'hover' ? null : p));
      }}
      className={`aic-card aic-search-hit aic-search-hit-${hit.type}`}
    >
      <div className="aic-search-hit-meta">
        <span className="aic-search-hit-type">{label}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={hit.created_at}>{hit.type === 'user' ? `Joined ${date}` : date}</time>
        <button
          className="orbit-tool ms-auto"
          aria-expanded={peek === 'pinned'}
          type="button"
          onClick={() => {
            clearTimeout(timer.current);
            show((p) => (p === 'pinned' ? null : 'pinned'));
          }}
        >
          {peek === 'pinned' ? 'Close preview' : 'Preview'}
        </button>
      </div>

      <h2 className="aic-search-hit-title">
        <Link to={searchHitPath(hit)} className="aic-search-hit-link">
          <TitleContent hit={hit} titleHighlights={titleHighlights} />
        </Link>
      </h2>

      {hit.type === 'user' && hit.username ? (
        <p className="aic-search-hit-handle">
          @
          {usernameHighlight ? (
            <HighlightedText segments={usernameHighlight.segments} />
          ) : (
            hit.username
          )}
        </p>
      ) : null}

      {snippets.map((highlight, index) => (
        <p key={`${highlight.field}-${index}`} className="aic-search-hit-snippet">
          <HighlightedText segments={highlight.segments} />
        </p>
      ))}

      {hit.author && authorName ? (
        <div className="aic-search-hit-author">
          <Avatar
            name={authorName}
            src={hit.author.avatar_url}
            size="sm"
            tone="accent"
            decorative
          />
          <span className="fw-semibold">{authorName}</span>
          <span className="aic-search-hit-handle-inline">@{hit.author.username}</span>
        </div>
      ) : null}
      {peek && <QuickLook hit={hit} pinned={peek === 'pinned'} close={() => show(null)} />}
    </article>
  );
}
