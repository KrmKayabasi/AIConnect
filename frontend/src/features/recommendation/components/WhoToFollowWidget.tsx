import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ErrorAlert } from '@/components/ui';
import { RECOMMENDATION_WIDGET_SIZE } from '@/config/recommendations';
import { FollowButton, profilePath, useFollowToggle } from '@features/feed';
import type { UserSummary } from '@/types/feed';
import {
  removeRecommendedUserFromCaches,
  useUserRecommendations,
} from '../hooks/recommendationQueries';

export interface WhoToFollowWidgetProps {
  enabled?: boolean;
  limit?: number;
}

function RecommendedUserRow({
  user,
  onFollowed,
}: {
  user: UserSummary;
  onFollowed: (userId: string) => void;
}) {
  const displayName = user.display_name || user.username;
  const follow = useFollowToggle({
    userId: user.id,
    displayName,
    followed: user.followed_by_me,
    onSuccess: (isFollowed) => {
      if (isFollowed) {
        onFollowed(user.id);
      }
    },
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
      </div>
      <div className="aic-user-row-action">
        <FollowButton follow={follow} size="sm" />
      </div>
    </li>
  );
}

/**
 * Home rail / recommendations rail widget for "Who to follow" (board 21, FR-55, FR-56).
 * Following removes the member after success; a failed follow keeps them with an inline error.
 */
export function WhoToFollowWidget({
  enabled = true,
  limit = RECOMMENDATION_WIDGET_SIZE,
}: WhoToFollowWidgetProps) {
  const queryClient = useQueryClient();
  const { data, isPending, isError, isRefetching, refetch } = useUserRecommendations(
    enabled,
    limit,
  );

  if (!enabled) {
    return null;
  }

  if (isPending) {
    return (
      <section
        className="aic-card"
        aria-label="Who to follow"
        aria-busy="true"
        data-testid="who-to-follow-loading"
      >
        <div className="aic-rec-widget-header mb-3">
          <h2 className="aic-card-title mb-0">Who to follow</h2>
        </div>
        <div className="d-flex flex-column gap-3">
          {Array.from({ length: Math.min(limit, RECOMMENDATION_WIDGET_SIZE) }, (_, idx) => (
            <div key={idx} className="d-flex align-items-center gap-2 placeholder-glow">
              <span
                className="placeholder rounded-circle flex-shrink-0"
                style={{ width: 40, height: 40 }}
              />
              <div className="flex-grow-1">
                <span className="placeholder col-7 mb-1 d-block" />
                <span className="placeholder col-4 d-block" />
              </div>
              <span className="placeholder col-3 rounded-pill" style={{ height: 28 }} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (isError && !data) {
    return (
      <section className="aic-card" aria-labelledby="who-to-follow-heading">
        <div className="aic-rec-widget-header mb-2">
          <h2 id="who-to-follow-heading" className="aic-card-title mb-0">
            Who to follow
          </h2>
        </div>
        <ErrorAlert
          title="Could not load people to follow"
          message="Check your connection and try again."
          onRetry={() => void refetch()}
          isRetrying={isRefetching}
        />
      </section>
    );
  }

  const users = (data?.items ?? []).slice(0, limit);
  if (users.length === 0) {
    return null;
  }

  const handleFollowed = (userId: string) => {
    removeRecommendedUserFromCaches(queryClient, userId);
  };

  return (
    <section className="aic-card" aria-labelledby="who-to-follow-heading">
      <div className="aic-rec-widget-header mb-3">
        <h2 id="who-to-follow-heading" className="aic-card-title mb-0">
          Who to follow
        </h2>
      </div>

      <ul className="aic-user-list">
        {users.map((member) => (
          <RecommendedUserRow key={member.id} user={member} onFollowed={handleFollowed} />
        ))}
      </ul>
    </section>
  );
}
