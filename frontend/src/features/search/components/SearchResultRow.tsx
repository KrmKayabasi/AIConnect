import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArticleIcon, Avatar, ClosedIssueIcon, CommunityIcon, IssueIcon } from '@/components/ui';
import { formatDay } from '@shared/utils/date';
import type { SearchHighlight, SearchHit } from '@/types/search';
import { SEARCH_TITLE_FIELDS, SEARCH_TYPE_LABELS, searchHitPath } from '../utils/searchState';
import { HighlightedText } from './HighlightedText';

export interface SearchResultRowProps {
  hit: SearchHit;
  /** The list holds this one type: the author's picture replaces the repeated type icon. */
  singleType?: boolean;
}

/** Matching fragments of one or more fields as one line of text. */
function Fragments({ highlights }: { highlights: SearchHighlight[] }) {
  return (
    <>
      {highlights.map((highlight, index) => (
        <span key={`${highlight.field}-${index}`}>
          {index > 0 ? ' … ' : null}
          <HighlightedText segments={highlight.segments} />
        </span>
      ))}
    </>
  );
}

function Lead({ hit, singleType }: Required<SearchResultRowProps>) {
  if (hit.type === 'user') {
    return <Avatar name={hit.title_or_excerpt} tone="accent" decorative />;
  }
  if (hit.author && (singleType || hit.type === 'post')) {
    return (
      <Avatar
        name={hit.author.display_name || hit.author.username}
        src={hit.author.avatar_url}
        tone="accent"
        decorative
      />
    );
  }
  const isClosed = hit.status === 'closed';
  const OwnIssueIcon = isClosed ? ClosedIssueIcon : IssueIcon;
  const TypeIcon =
    hit.type === 'article' ? ArticleIcon : hit.type === 'issue' ? OwnIssueIcon : CommunityIcon;
  return (
    <span
      className={`aic-rec-item-tile is-${hit.type} ${isClosed ? 'is-closed' : ''}`.trim()}
      aria-hidden="true"
    >
      <TypeIcon size={20} />
    </span>
  );
}

/** What the hit is, whose it is and since when, as one phrase: "Issue by Mert Yılmaz, 20 Dec". */
function Meta({ hit, singleType }: Required<SearchResultRowProps>) {
  const date = <time dateTime={hit.created_at}>{formatDay(hit.created_at)}</time>;
  let phrase: ReactNode;
  if (hit.type === 'user') {
    const handle = hit.highlights.find((highlight) => highlight.field === 'username');
    phrase = (
      <>
        @{handle ? <HighlightedText segments={handle.segments} /> : hit.username}, joined {date}
      </>
    );
  } else if (hit.type === 'community') {
    phrase = (
      <>
        {singleType ? 'Since ' : 'Community, since '}
        {date}
      </>
    );
  } else {
    const author = hit.author ? hit.author.display_name || hit.author.username : null;
    const label = SEARCH_TYPE_LABELS[hit.type];
    phrase = author ? (
      <>
        {singleType ? 'By' : `${label} by`} {author}, {date}
        {hit.status === 'closed' ? ', closed' : null}
      </>
    ) : (
      <>
        {label}, {date}
        {hit.status === 'closed' ? ', closed' : null}
      </>
    );
  }
  return <p className="aic-row-by">{phrase}</p>;
}

/**
 * One search hit (FR-51): title or post text with the matches marked, the matching passage when
 * the match is in the body, and who and when. The whole row opens the hit's page.
 */
export function SearchResultRow({ hit, singleType = false }: SearchResultRowProps) {
  const titleField = SEARCH_TITLE_FIELDS[hit.type];
  // A post has no title: its matching body fragments stand in for the excerpt.
  const title = hit.highlights.filter((highlight) => highlight.field === titleField);
  // One passage is enough to judge a hit; long articles match in many.
  const passage = hit.highlights.find(
    (highlight) => highlight.field !== titleField && highlight.field !== 'username',
  );

  return (
    <article className="aic-row">
      <Lead hit={hit} singleType={singleType} />
      <div className="aic-row-text">
        <h2 className={`aic-row-title ${hit.type === 'post' ? 'is-post' : ''}`.trim()}>
          <Link to={searchHitPath(hit)} className="aic-row-link">
            {title.length > 0 ? <Fragments highlights={title} /> : hit.title_or_excerpt}
          </Link>
        </h2>
        {passage ? (
          <p className="aic-row-excerpt aic-search-passage">
            <HighlightedText segments={passage.segments} />
          </p>
        ) : null}
        <Meta hit={hit} singleType={singleType} />
      </div>
    </article>
  );
}
