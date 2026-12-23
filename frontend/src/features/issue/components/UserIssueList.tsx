import { Link } from 'react-router-dom';
import { EmptyState, ErrorAlert, LoadMore } from '@/components/ui';
import { flattenPages } from '@shared/utils/pages';
import { useUserIssues } from '../hooks/issueQueries';
import { formatIssueError } from '../utils/issueFormat';
import { IssueCardSkeleton, IssueSummaryCard } from './IssueSummaryCard';

export interface UserIssueListProps {
  userId: string;
  username: string;
  isOwn: boolean;
}

/** A member's technical issues, newest first, with cursor "Load more" (FR-05, FR-31). */
export function UserIssueList({ userId, username, isOwn }: UserIssueListProps) {
  const query = useUserIssues(userId);

  if (query.isPending) {
    return (
      <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading issues">
        <IssueCardSkeleton />
        <IssueCardSkeleton />
      </div>
    );
  }

  if (query.isError && !query.data) {
    return (
      <ErrorAlert
        title="Could not load issues"
        message={formatIssueError(
          query.error,
          isOwn
            ? 'The issue list did not load. Your profile details are still shown.'
            : 'The issue list did not load. Profile details are still shown.',
        )}
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }

  const issues = flattenPages(query.data);

  if (issues.length === 0) {
    return (
      <div className="aic-card">
        <EmptyState
          title="No issues yet"
          description={
            isOwn
              ? 'Technical issues you open will appear here.'
              : `@${username} has not opened any issues yet.`
          }
          action={
            isOwn ? (
              <Link to="/issues/new" className="btn btn-primary btn-sm">
                Open issue
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="d-flex flex-column gap-3">
      {issues.map((issue) => (
        <IssueSummaryCard key={issue.id} issue={issue} />
      ))}

      <LoadMore query={query} errorMessage="More issues did not load." />
    </div>
  );
}
