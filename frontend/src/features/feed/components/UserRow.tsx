import { CommonGround } from '@features/account';
import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import type { UserSummary } from '@/types/feed';
import { profilePath } from '@shared/utils/paths';
import { useFollowToggle } from '../hooks/useFollowToggle';
import { FollowButton } from './FollowButton';

export interface UserRowProps {
  user: UserSummary;
  /** The signed-in member's own row says "You" instead of offering Follow. */
  isViewer?: boolean;
  compare?: boolean;
}

/**
 * One member in a list: avatar, name, handle and Follow. The row stays after a follow and shows
 * "Following", as on X, so a mis-click is easy to undo.
 */
export function UserRow({ user, isViewer = false, compare }: UserRowProps) {
  const displayName = user.display_name || user.username;
  const follow = useFollowToggle({
    userId: user.id,
    displayName,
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
        <Avatar name={displayName} src={user.avatar_url} tone="accent" decorative />
      </Link>
      <div className="aic-user-row-text">
        <Link to={profilePath(user.username)} className="aic-user-row-name">
          {displayName}
        </Link>
        <span className="aic-user-row-handle">@{user.username}</span>
        {compare && <CommonGround name={user.username} following={follow.followed} rail />}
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
