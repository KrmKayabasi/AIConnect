import { EmptyState, ErrorAlert, LoadingSpinner, LoadMore } from '@/components/ui';
import type { FollowListKind } from '@/types/feed';
import { useFollowList } from '../hooks/feedQueries';
import { UserRow } from './UserRow';

export interface UserListProps {
  userId: string;
  username: string;
  kind: FollowListKind;
  /** Signed-in user, so their own row shows "You" instead of a Follow button. */
  viewerId: string | null;
}

/** Followers or following of one member, cursor paginated (FR-16). */
export function UserList({ userId, username, kind, viewerId }: UserListProps) {
  const query = useFollowList(userId, kind);

  const label = kind === 'followers' ? 'Followers' : 'Following';

  if (query.isPending) {
    return (
      <div className="aic-card py-4" aria-busy="true">
        <LoadingSpinner size="md" label={`Loading ${label.toLowerCase()}…`} showLabel />
      </div>
    );
  }

  if (query.isError) {
    return (
      <ErrorAlert
        title={`Could not load ${label.toLowerCase()}`}
        message="The list did not load. Try again."
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }

  const users = query.data.pages.flatMap((page) => page.items);

  if (users.length === 0) {
    return (
      <div className="aic-card">
        <EmptyState
          title={kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
          description={
            kind === 'followers'
              ? `Nobody follows u/${username} yet.`
              : `@${username} does not follow anyone yet.`
          }
        />
      </div>
    );
  }

  return (
    <div className="aic-card aic-card-list">
      <ul className="aic-user-list" aria-label={`${label} of @${username}`}>
        {users.map((user) => (
          <UserRow key={user.id} user={user} isViewer={user.id === viewerId} />
        ))}
      </ul>

      <LoadMore
        query={query}
        errorMessage="More people did not load."
        className="d-flex justify-content-center pt-2"
        errorClassName="mt-2"
      />
    </div>
  );
}
