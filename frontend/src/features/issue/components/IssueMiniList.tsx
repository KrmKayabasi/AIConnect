import { Link } from 'react-router-dom';
import type { IssueSummary } from '@/types/issue';
import { issuePath } from '../utils/issueFormat';
import { IssueCounts } from './IssueCounts';

export interface IssueMiniListProps {
  id: string;
  title: string;
  issues: IssueSummary[];
  seeAllHref: string;
  showStatus?: boolean;
}

/** A few issues in the right rail: title, then status and counts. */
export function IssueMiniList({
  id,
  title,
  issues,
  seeAllHref,
  showStatus = false,
}: IssueMiniListProps) {
  if (issues.length === 0) {
    return null;
  }
  return (
    <section className="aic-card" aria-labelledby={id}>
      <div className="aic-rec-widget-header">
        <h2 id={id} className="aic-card-title mb-0">
          {title}
        </h2>
        <Link to={seeAllHref} className="aic-rec-see-all" aria-label={`See all: ${title}`}>
          See all
        </Link>
      </div>
      <ul className="aic-issue-mini-list">
        {issues.map((issue) => (
          <li key={issue.id} className="aic-row">
            <Link to={issuePath(issue.id)} className="aic-row-link aic-issue-mini-title">
              {issue.title}
            </Link>
            <span className="aic-issue-mini-meta">
              {showStatus ? <span>{issue.status === 'open' ? 'Open' : 'Closed'}</span> : null}
              <IssueCounts issue={issue} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
