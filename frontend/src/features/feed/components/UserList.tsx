import { Link } from 'react-router-dom';
import { Avatar, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import type { FollowListKind, UserSummary } from '@/types/feed';
import { useFollowList } from '../hooks/feedQueries';
import { useFollowToggle } from '../hooks/useFollowToggle';
import { profilePath } from '../utils/postFormat';
import { FollowButton } from './FollowButton';

export interface UserListProps {
  userId: string;
  username: string;
  kind: FollowListKind;
  /** Signed-in user, so their own row shows "You" instead of a Follow button. */
  viewerId: string | null;
}

function UserRow({ user, isViewer }: { user: UserSummary; isViewer: boolean }) {
  const follow = useFollowToggle({
    userId: user.id,
    displayName: user.display_name || user.username,
    followed: user.followed_by_me,
  });

  return (
    <li className="aic-user-row">
      <Link
        to={profilePath(user.username)}
        className="d-inline-flex"
        tabIndex={-1}
        aria-hidden="true"
      >
        <Avatar name={user.display_name} src={user.avatar_url} tone="accent" decorative />
      </Link>
      <div className="aic-user-row-text">
        <Link to={profilePath(user.username)} className="aic-user-row-name">
          {user.display_name || user.username}
        </Link>
        <span className="aic-user-row-handle">u/{user.username}</span>
      </div>
      <div className="aic-user-row-action">
        {isViewer ? (
          <span className="aic-you-badge">You</span>
        ) : (
          <FollowButton follow={follow} size="sm" />
        )}
      </div>
    </li>
  );
}

/** Followers or following of one member, cursor paginated (FR-16). */
export function UserList({ userId, username, kind, viewerId }: UserListProps) {
  const query = useFollowList(userId, kind);
  // Read before the state checks below narrow `query`.
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = query;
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
              : `u/${username} does not follow anyone yet.`
          }
        />
      </div>
    );
  }

  return (
    <div className="aic-card aic-card-list">
      <ul className="aic-user-list" aria-label={`${label} of u/${username}`}>
        {users.map((user) => (
          <UserRow key={user.id} user={user} isViewer={user.id === viewerId} />
        ))}
      </ul>

      {nextPageFailed ? (
        <ErrorAlert
          className="mt-2"
          message="More people did not load."
          onRetry={() => void fetchNextPage()}
          isRetrying={isFetchingNextPage}
        />
      ) : null}

      {hasNextPage ? (
        <div className="d-flex justify-content-center pt-2">
          <button
            type="button"
            className="btn aic-btn-surface"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? (
              <LoadingSpinner size="sm" variant="inherit" label="Loading…" showLabel inline />
            ) : (
              'Load more'
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}
