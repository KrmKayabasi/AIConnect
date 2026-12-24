import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { TagResponse } from '@/types/article';
import type { UserSummary } from '@/types/feed';
import { formatDay } from '@shared/utils/date';
import { ArticleIcon, ClosedIssueIcon, IssueIcon } from './icons';

export interface ListRowProps {
  kind: 'article' | 'issue';
  /** A closed issue gets its own icon, like the badge on its page. */
  closed?: boolean;
  children: ReactNode;
}

/** One article or issue in a list: its type tile, then whatever the row holds. */
export function ListRow({ kind, closed = false, children }: ListRowProps) {
  const TypeIcon = kind === 'article' ? ArticleIcon : closed ? ClosedIssueIcon : IssueIcon;
  return (
    <article className={`aic-row is-${kind} ${closed ? 'is-closed' : ''}`.trim()}>
      <span className="aic-rec-item-tile">
        <TypeIcon size={20} aria-hidden="true" />
        <span className="visually-hidden">{kind === 'article' ? 'Article' : 'Issue'}</span>
      </span>
      {children}
    </article>
  );
}

export interface ListRowByLineProps {
  tag: TagResponse | undefined;
  tagHref: (tagId: string) => string;
  author: UserSummary;
  date: string;
  note?: string;
}

/** The line under a row's title: tag, author and day. */
export function ListRowByLine({ tag, tagHref, author, date, note }: ListRowByLineProps) {
  return (
    <p className="aic-row-by">
      {tag ? (
        <>
          <Link to={tagHref(tag.id)} className="aic-row-tag">
            #{tag.name}
          </Link>{' '}
        </>
      ) : null}
      by {author.display_name || author.username}, <time dateTime={date}>{formatDay(date)}</time>
      {note ? `, ${note}` : null}
    </p>
  );
}
