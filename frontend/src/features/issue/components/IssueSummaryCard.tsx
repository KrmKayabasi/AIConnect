import { SaveButton } from '@/components/studio/SaveButton';
import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import type { IssueSummary } from '@/types/issue';
import {
  authorProfilePath,
  formatCountLabel,
  formatIssueDate,
  formatIssueEditedTooltip,
  issueListFilterPath,
  issuePath,
} from '../utils/issueFormat';
import { IssueStatusBadge } from './IssueStatusBadge';

export interface IssueSummaryCardProps {
  issue: IssueSummary;
  headingLevel?: 'h2' | 'h3';
}

export function IssueCardSkeleton() {
  return (
    <div className="aic-card aic-skeleton-card" aria-hidden="true">
      <div className="d-flex align-items-center gap-2 mb-2">
        <span className="aic-skeleton" style={{ width: '64px', height: '1.25rem' }} />
        <span className="aic-skeleton" style={{ width: '96px' }} />
      </div>
      <span className="aic-skeleton mb-3" style={{ width: '74%', height: '1.125rem' }} />
      <div className="d-flex align-items-center gap-2">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '210px' }} />
      </div>
    </div>
  );
}

/** Issue summary card used on the main issues list (board 14) and profile Issues tab. */
export function IssueSummaryCard({ issue, headingLevel = 'h2' }: IssueSummaryCardProps) {
  const authorName = issue.author.display_name || issue.author.username;
  const authorHref = authorProfilePath(issue.author.username);
  const detailHref = issuePath(issue.id);
  const editTooltip = formatIssueEditedTooltip(issue.edited_at);
  const Heading = headingLevel;

  return (
    <article className="aic-card aic-issue-card">
      <div className="aic-issue-card-top">
        <div className="aic-article-taxonomy">
          <IssueStatusBadge status={issue.status} />
          {issue.tags.map((tag) => (
            <Link
              key={tag.id}
              to={issueListFilterPath({ tagId: tag.id })}
              className="aic-tag aic-tag-link"
            >
              {tag.name}
            </Link>
          ))}
        </div>
        <SaveButton kind="issue" id={issue.id} />
      </div>

      <Heading className="aic-article-card-title">
        <Link to={detailHref} className="aic-article-title-link">
          {issue.title}
        </Link>
      </Heading>

      <footer className="aic-issue-card-meta">
        <div className="aic-issue-card-author">
          <Link
            to={authorHref}
            className="d-inline-flex flex-shrink-0"
            tabIndex={-1}
            aria-hidden="true"
          >
            <Avatar
              name={authorName}
              src={issue.author.avatar_url}
              size="sm"
              tone="accent"
              decorative
            />
          </Link>
          <Link to={authorHref} className="aic-post-link fw-semibold">
            {authorName}
          </Link>
          <span className="aic-article-handle">@{issue.author.username}</span>
          <span className="aic-article-card-date">
            · <time dateTime={issue.created_at}>{formatIssueDate(issue.created_at)}</time>
            {issue.edited_at ? (
              <span className="aic-post-edited" title={editTooltip}>
                {' '}
                · edited
              </span>
            ) : null}
          </span>
        </div>

        <div className="aic-issue-card-counts">
          <span>{formatCountLabel(issue.reply_count, 'reply', 'replies')}</span>
          <span aria-hidden="true">·</span>
          <span>{formatCountLabel(issue.solution_count, 'solution', 'solutions')}</span>
        </div>
      </footer>
    </article>
  );
}
