import { ReplyIcon, SolutionIcon } from '@/components/ui';
import type { IssueSummary } from '@/types/issue';
import { formatCountLabel } from '../utils/issueFormat';

/** Solutions and replies of an issue as icons with numbers; the words are for screen readers. */
export function IssueCounts({
  issue,
}: {
  issue: Pick<IssueSummary, 'solution_count' | 'reply_count'>;
}) {
  const solutions = formatCountLabel(issue.solution_count, 'solution', 'solutions');
  const replies = formatCountLabel(issue.reply_count, 'reply', 'replies');
  return (
    <span className="aic-issue-counts">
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
    </span>
  );
}
