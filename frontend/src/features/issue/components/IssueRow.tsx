import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import type { IssueListStatus, IssueSummary } from '@/types/issue';
import { formatDay } from '@shared/utils/date';
import { issueListFilterPath, issuePath } from '../utils/issueFormat';
import { IssueCounts } from './IssueCounts';
import { IssueStatusBadge } from './IssueStatusBadge';

export interface IssueRowProps {
  issue: IssueSummary;
  /** The list's status filter: its tag links keep it, and only a mixed list marks closed issues. */
  listStatus: IssueListStatus;
}

/** One issue on the issues list: the question, its tags, who asked it, and its counts. */
export function IssueRow({ issue, listStatus }: IssueRowProps) {
  const authorName = issue.author.display_name || issue.author.username;
  return (
    <article className="aic-row is-issue">
      <Avatar name={authorName} src={issue.author.avatar_url} tone="accent" decorative />
      <div className="aic-row-text">
        <h2 className="aic-row-title">
          <Link to={issuePath(issue.id)} className="aic-row-link">
            {issue.title}
          </Link>
        </h2>
        <p className="aic-row-by">
          {listStatus === 'all' && issue.status === 'closed' ? (
            <>
              <IssueStatusBadge status="closed" />{' '}
            </>
          ) : null}
          {issue.tags.map((tag) => (
            <span key={tag.id}>
              <Link
                to={issueListFilterPath({ tagId: tag.id, status: listStatus })}
                className="aic-row-tag"
              >
                #{tag.name}
              </Link>{' '}
            </span>
          ))}
          by {authorName}
          <span className="aic-issue-row-date">
            , <time dateTime={issue.created_at}>{formatDay(issue.created_at)}</time>
          </span>
        </p>
      </div>
      <IssueCounts issue={issue} />
    </article>
  );
}
