import { SaveButton } from '@/components/studio/SaveButton';
import { ListRow, ListRowByLine } from '@/components/ui';
import type { IssueSummary } from '@/types/issue';
import { Link } from 'react-router-dom';
import { issueListFilterPath, issuePath } from '../utils/issueFormat';
import { IssueCounts } from './IssueCounts';

export interface IssueRowProps {
  issue: IssueSummary;
  /** Shown instead of the first tag when the issue has one of these. */
  preferredTagIds?: ReadonlySet<string>;
  headingLevel?: 'h2' | 'h3';
}

/**
 * One issue wherever issues are listed (Issues, Explore, profile): the question, then its
 * solutions and replies as icons at the end of the row.
 */
export function IssueRow({ issue, preferredTagIds, headingLevel: Heading = 'h2' }: IssueRowProps) {
  return (
    <ListRow kind="issue" closed={issue.status === 'closed'}>
      <div className="aic-row-text">
        <Heading className="aic-row-title">
          <Link to={issuePath(issue.id)} className="aic-row-link">
            {issue.title}
          </Link>
        </Heading>
        <ListRowByLine
          tag={issue.tags.find((tag) => preferredTagIds?.has(tag.id)) ?? issue.tags[0]}
          tagHref={(tagId) => issueListFilterPath({ tagId })}
          author={issue.author}
          date={issue.created_at}
          note={issue.status === 'closed' ? 'closed' : undefined}
        />
      </div>
      <IssueCounts issue={issue} />
      <SaveButton kind="issue" id={issue.id} />
    </ListRow>
  );
}
