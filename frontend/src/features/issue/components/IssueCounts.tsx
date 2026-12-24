import { Link } from 'react-router-dom';
import { ReplyIcon, SolutionIcon } from '@/components/ui';
import type { IssueSummary } from '@/types/issue';
import { formatCountLabel, issuePath } from '../utils/issueFormat';

/**
 * Solutions and replies of an issue as icons with numbers; the words are for screen readers. They
 * open the issue like the rest of its row, whose title is the link the keyboard stops at.
 */
export function IssueCounts({
  issue,
}: {
  issue: Pick<IssueSummary, 'id' | 'solution_count' | 'reply_count'>;
}) {
  const solutions = formatCountLabel(issue.solution_count, 'solution', 'solutions');
  const replies = formatCountLabel(issue.reply_count, 'reply', 'replies');
  return (
    <Link to={issuePath(issue.id)} className="aic-issue-counts" tabIndex={-1}>
      <span className={issue.solution_count > 0 ? 'is-solved' : undefined} title={solutions}>
        <SolutionIcon />
        <span aria-hidden="true">{issue.solution_count}</span>
        <span className="visually-hidden">{solutions}</span>
      </span>
      <span title={replies}>
        <ReplyIcon />
        <span aria-hidden="true">{issue.reply_count}</span>
        <span className="visually-hidden">{replies}</span>
      </span>
    </Link>
  );
}
