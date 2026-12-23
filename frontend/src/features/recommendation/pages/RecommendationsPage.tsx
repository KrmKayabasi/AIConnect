import { SaveButton } from '@/components/studio/SaveButton';
import { SectionArt } from '@/components/motion/SectionArt';
import { Link } from 'react-router-dom';
import { Avatar, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import {
  RECOMMENDATION_CONTENT_PAGE_SIZE,
  RECOMMENDATION_USERS_PAGE_SIZE,
} from '@/config/recommendations';
import { useAuth } from '@features/account';
import { flattenPages, formatPostAge, profilePath } from '@features/feed';
import type { ContentRecommendation } from '@/types/recommendation';
import { WhoToFollowWidget } from '../components/WhoToFollowWidget';
import { useInfiniteContentRecommendations } from '../hooks/recommendationQueries';

function ContentRecommendationCard({ item }: { item: ContentRecommendation }) {
  const authorName = item.author.display_name || item.author.username;
  const isArticle = item.type === 'article';
  const targetPath = isArticle ? `/articles/${item.id}` : `/issues/${item.id}`;
  const timestamp = isArticle ? (item.published_at ?? item.created_at) : item.created_at;

  return (
    <article className="aic-card aic-rec-card">
      <div className="aic-rec-card-head">
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span
            className={`aic-rec-type-badge ${isArticle ? 'aic-rec-type-badge--article' : 'aic-rec-type-badge--issue'}`}
          >
            {isArticle ? 'Article' : 'Issue'}
          </span>
          {!isArticle ? (
            <span
              className={`aic-rec-status-pill ${item.status === 'open' ? 'aic-rec-status-pill--open' : 'aic-rec-status-pill--closed'}`}
            >
              {item.status === 'open' ? 'Open' : 'Closed'}
            </span>
          ) : null}
        </div>
        <div className="d-flex gap-1 align-items-center">
          <span className="text-body-secondary small">{formatPostAge(timestamp)}</span>
          <SaveButton kind={isArticle ? 'article' : 'issue'} id={item.id} />
        </div>
      </div>

      <h3 className="aic-rec-card-title">
        <Link to={targetPath} className="aic-post-link">
          {item.title}
        </Link>
      </h3>

      {isArticle && item.excerpt ? (
        <p className="aic-rec-card-excerpt mb-0">{item.excerpt}</p>
      ) : null}

      {!isArticle ? (
        <p className="aic-rec-card-stats mb-0">
          {item.solution_count} {item.solution_count === 1 ? 'solution' : 'solutions'} &middot;{' '}
          {item.reply_count} {item.reply_count === 1 ? 'reply' : 'replies'}
        </p>
      ) : null}

      {item.tags.length > 0 ? (
        <div className="aic-rec-tags" aria-label="Tags">
          {item.tags.map((tag) => (
            <span key={tag.id} className="aic-rec-tag">
              #{tag.name}
            </span>
          ))}
        </div>
      ) : null}

      <div className="aic-rec-card-author">
        <Link
          to={profilePath(item.author.username)}
          className="d-inline-flex align-items-center gap-2 text-decoration-none text-body"
        >
          <Avatar
            name={authorName}
            src={item.author.avatar_url}
            size="sm"
            tone="accent"
            decorative
          />
          <span className="fw-semibold small">{authorName}</span>
          <span className="text-body-secondary small">@{item.author.username}</span>
        </Link>
      </div>
    </article>
  );
}

/**
 * Full recommendations page (`/recommendations`, WBS-9.4):
 * cursor-paginated "Suggested for you" content list + "Who to follow" (`limit=20`).
 */
export function RecommendationsPage() {
  const { isAuthenticated } = useAuth();
  const contentQuery = useInfiniteContentRecommendations(
    isAuthenticated,
    RECOMMENDATION_CONTENT_PAGE_SIZE,
  );
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = contentQuery;

  const items = flattenPages(contentQuery.data);

  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="recommendations-title">
        <header className="aic-page-header section-mast">
          <SectionArt model="compass" />
          <div>
            <h1 id="recommendations-title" className="aic-page-title">
              Explore
            </h1>
            <p className="aic-page-subtitle">
              Articles and issues picked from your tags and activity, and people worth following.
            </p>
          </div>
        </header>

        {contentQuery.isPending ? (
          <div
            className="d-flex flex-column gap-3"
            aria-busy="true"
            aria-label="Loading recommendations"
          >
            {Array.from({ length: 3 }, (_, idx) => (
              <div key={idx} className="aic-card placeholder-glow">
                <span className="placeholder col-2 rounded-pill mb-2 d-block" />
                <span className="placeholder col-8 mb-2 d-block" />
                <span className="placeholder col-11 mb-2 d-block" />
                <span className="placeholder col-4 d-block" />
              </div>
            ))}
          </div>
        ) : null}

        {contentQuery.isError && !contentQuery.data ? (
          <ErrorAlert
            title="Could not load recommendations"
            message="Check your connection and try again."
            onRetry={() => void contentQuery.refetch()}
            isRetrying={contentQuery.isRefetching}
          />
        ) : null}

        {contentQuery.data && items.length === 0 && !hasNextPage ? (
          <div className="aic-card">
            <EmptyState
              title="No content recommendations yet"
              description="Follow members or add interest tags to your profile, or explore published articles and open issues."
              action={
                <div className="d-flex gap-2 flex-wrap justify-content-center">
                  <Link to="/articles" className="btn aic-btn-surface btn-sm">
                    Browse articles
                  </Link>
                  <Link to="/issues" className="btn btn-primary btn-sm">
                    Browse issues
                  </Link>
                </div>
              }
            />
          </div>
        ) : null}

        {items.length > 0 ? (
          <div className="d-flex flex-column gap-3" aria-label="Recommended content">
            {items.map((item) => (
              <ContentRecommendationCard key={`${item.type}-${item.id}`} item={item} />
            ))}

            {nextPageFailed ? (
              <ErrorAlert
                message="More recommendations did not load."
                onRetry={() => void fetchNextPage()}
                isRetrying={isFetchingNextPage}
              />
            ) : null}

            {hasNextPage && !nextPageFailed ? (
              <div className="d-flex justify-content-center">
                <button
                  type="button"
                  className="btn aic-btn-surface"
                  onClick={() => void fetchNextPage()}
                  disabled={isFetchingNextPage}
                  aria-busy={isFetchingNextPage || undefined}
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
        ) : null}
      </section>

      <aside className="aic-page-rail" aria-label="Who to follow">
        <WhoToFollowWidget enabled={isAuthenticated} limit={RECOMMENDATION_USERS_PAGE_SIZE} />
      </aside>
    </div>
  );
}
