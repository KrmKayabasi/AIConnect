import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorAlert } from '@/components/ui';
import { RECOMMENDATION_WIDGET_SIZE } from '@/config/recommendations';
import { UserRow } from '@features/feed';
import { useUserRecommendations } from '../hooks/recommendationQueries';

export interface WhoToFollowWidgetProps {
  enabled?: boolean;
  limit?: number;
  /** On Explore, "Show more" opens the rest of the list in place instead of linking there. */
  expandable?: boolean;
}

/**
 * Home rail / recommendations rail widget for "Who to follow" (board 21, FR-55, FR-56).
 * A followed member stays in the list as "Following" until the suggestions are fetched again.
 */
export function WhoToFollowWidget({
  enabled = true,
  limit = RECOMMENDATION_WIDGET_SIZE,
  expandable = false,
}: WhoToFollowWidgetProps) {
  const [expanded, setExpanded] = useState(false);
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

  const available = (data?.items ?? []).slice(0, limit);
  const collapsed = expandable && !expanded;
  const users = collapsed ? available.slice(0, RECOMMENDATION_WIDGET_SIZE) : available;
  if (users.length === 0) {
    return null;
  }

  return (
    <section className="aic-card" aria-labelledby="who-to-follow-heading">
      <div className="aic-rec-widget-header mb-3">
        <h2 id="who-to-follow-heading" className="aic-card-title mb-0">
          Who to follow
        </h2>
      </div>

      <ul className="aic-user-list">
        {users.map((member) => (
          <UserRow key={member.id} user={member} compare />
        ))}
      </ul>
      {!expandable ? (
        <Link to="/explore" className="aic-rec-widget-more">
          Show more
        </Link>
      ) : users.length < available.length ? (
        <button type="button" className="aic-rec-widget-more" onClick={() => setExpanded(true)}>
          Show more
        </button>
      ) : null}
    </section>
  );
}
