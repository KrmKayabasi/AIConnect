import { Link } from 'react-router-dom';
import { EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { useUserArticles } from '../hooks/articleQueries';
import { dedupeArticles } from '../utils/articleFormat';
import { ArticleCardSkeleton, ArticleSummaryCard } from './ArticleSummaryCard';

export interface UserArticleListProps {
  userId: string;
  username: string;
  isOwn: boolean;
}

/** A member's published articles, newest first, with cursor "Load more" (FR-05, FR-27). */
export function UserArticleList({ userId, username, isOwn }: UserArticleListProps) {
  const query = useUserArticles(userId);
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = query;

  if (query.isPending) {
    return (
      <div className="aic-article-list" aria-busy="true" aria-label="Loading articles">
        <ArticleCardSkeleton />
        <ArticleCardSkeleton />
      </div>
    );
  }

  if (query.isError && !query.data) {
    return (
      <ErrorAlert
        title="Could not load articles"
        message="The article list did not load. Your profile details are still shown."
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }

  const articles = dedupeArticles(query.data);

  if (articles.length === 0) {
    return (
      <div className="aic-card">
        <EmptyState
          title="No articles yet"
          description={
            isOwn
              ? 'Your published technical articles will appear here.'
              : `@${username} has not published any articles yet.`
          }
          action={
            isOwn ? (
              <Link to="/articles/new" className="btn btn-primary btn-sm">
                Write article
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="d-flex flex-column gap-3">
      <div className="aic-article-list">
        {articles.map((article) => (
          <ArticleSummaryCard key={article.id} article={article} />
        ))}
      </div>

      {nextPageFailed ? (
        <ErrorAlert
          message="More articles did not load."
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
  );
}
