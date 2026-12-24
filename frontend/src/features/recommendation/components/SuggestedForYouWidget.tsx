import { Link } from 'react-router-dom';
import { ArticleIcon, ClosedIssueIcon, ErrorAlert, IssueIcon } from '@/components/ui';
import { RECOMMENDATION_WIDGET_SIZE } from '@/config/recommendations';
import type { ContentRecommendation } from '@/types/recommendation';
import { useContentRecommendationsWidget } from '../hooks/recommendationQueries';

export interface SuggestedForYouWidgetProps {
  enabled?: boolean;
  limit?: number;
  showEmpty?: boolean;
}

function itemPath(item: ContentRecommendation): string {
  return item.type === 'article' ? `/articles/${item.id}` : `/issues/${item.id}`;
}

/**
 * Home rail / inline widget for "Suggested for you" (Paper R1 "RecItem", FR-54, FR-56): a type
 * tile, the title, then "Article by author, #tag". The whole row opens the item.
 * Loads and retries independently from the home feed; hidden when empty.
 */
export function SuggestedForYouWidget({
  enabled = true,
  showEmpty = false,
  limit = RECOMMENDATION_WIDGET_SIZE,
}: SuggestedForYouWidgetProps) {
  const { data, isPending, isError, isRefetching, refetch } = useContentRecommendationsWidget(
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
        aria-label="Suggested for you"
        aria-busy="true"
        data-testid="suggested-for-you-loading"
      >
        <div className="aic-rec-widget-header mb-3">
          <h2 className="aic-card-title mb-0">Suggested for you</h2>
        </div>
        <div className="d-flex flex-column gap-3">
          {Array.from({ length: limit }, (_, idx) => (
            <div key={idx} className="aic-rec-skeleton">
              <span className="placeholder col-3 rounded-pill mb-2 d-block" />
              <span className="placeholder col-10 mb-1 d-block" />
              <span className="placeholder col-6 d-block" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (isError && !data) {
    return (
      <section className="aic-card" aria-labelledby="suggested-for-you-heading">
        <div className="aic-rec-widget-header mb-2">
          <h2 id="suggested-for-you-heading" className="aic-card-title mb-0">
            Suggested for you
          </h2>
        </div>
        <ErrorAlert
          title="Could not load suggestions"
          message="Check your connection and try again."
          onRetry={() => void refetch()}
          isRetrying={isRefetching}
        />
      </section>
    );
  }

  const items = (data?.items ?? []).slice(0, limit);
  if (!showEmpty && items.length === 0) {
    return null;
  }

  return (
    <section className="aic-card" aria-labelledby="suggested-for-you-heading">
      <div className="aic-rec-widget-header mb-3">
        <h2 id="suggested-for-you-heading" className="aic-card-title mb-0">
          Suggested for you
        </h2>
        <Link to="/explore" className="aic-rec-see-all">
          See all
        </Link>
      </div>

      {items.length === 0 ? (
        <p className="mb-0">
          No picks yet. Add interests in Explore to help us find articles and issues for you.
        </p>
      ) : (
        <ul className="aic-rec-list">
          {items.map((item) => {
            const authorName = item.author.display_name || item.author.username;
            const isArticle = item.type === 'article';
            const isClosed = item.type === 'issue' && item.status === 'closed';
            const TypeIcon = isArticle ? ArticleIcon : isClosed ? ClosedIssueIcon : IssueIcon;
            return (
              <li
                key={`${item.type}-${item.id}`}
                className={`aic-rec-item ${isArticle ? 'is-article' : 'is-issue'} ${isClosed ? 'is-closed' : ''}`.trim()}
              >
                <span className="aic-rec-item-tile" aria-hidden="true">
                  <TypeIcon size={18} />
                </span>
                <div className="aic-rec-item-text">
                  <Link to={itemPath(item)} className="aic-rec-item-title">
                    {item.title}
                  </Link>
                  <span className="aic-rec-item-meta">
                    <span>{isArticle ? 'Article' : isClosed ? 'Closed issue' : 'Issue'}</span> by{' '}
                    {authorName}
                    {item.tags.slice(0, 3).map((tag) => (
                      <span key={tag.id}>
                        , <span>#{tag.name}</span>
                      </span>
                    ))}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
