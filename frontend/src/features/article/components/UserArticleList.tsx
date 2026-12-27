import { Link } from 'react-router-dom';
import { EmptyState, ErrorAlert, LoadMore } from '@/components/ui';
import { flattenPages } from '@shared/utils/pages';
import { useUserArticles } from '../hooks/articleQueries';
import { ArticleCardSkeleton, ArticleSummaryCard } from './ArticleSummaryCard';

export interface UserArticleListProps {
  userId: string;
  username: string;
  isOwn: boolean;
}

/** A member's published articles, newest first, with cursor "Load more" (FR-05, FR-27). */
export function UserArticleList({ userId, username, isOwn }: UserArticleListProps) {
  const query = useUserArticles(userId);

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

  const articles = flattenPages(query.data);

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

      <LoadMore query={query} errorMessage="More articles did not load." />
    </div>
  );
}
