import type { ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import { useArticles, useArticleTags, useTopics } from '../hooks/articleQueries';
import { dedupeArticles } from '../utils/articleFormat';
import { ArticleCardSkeleton, ArticleSummaryCard } from '../components/ArticleSummaryCard';

/**
 * Published articles list with URL-persisted topic + tag intersection filters and cursor
 * pagination (board 10, FR-26, FR-27, US-16).
 */
export function ArticlesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTopicId = searchParams.get('topic')?.trim() || null;
  const rawTagId = searchParams.get('tag')?.trim() || null;

  const topicsQuery = useTopics();
  const tagsQuery = useArticleTags();
  const articlesQuery = useArticles({ topicId: rawTopicId, tagId: rawTagId });

  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = articlesQuery;

  const topics = topicsQuery.data ?? [];
  const tags = tagsQuery.data ?? [];
  const hasFilters = Boolean(rawTopicId || rawTagId);
  const bothFiltersActive = Boolean(rawTopicId && rawTagId);

  const topicMissingFromOptions =
    Boolean(rawTopicId) && !topics.some((topic) => topic.id === rawTopicId);
  const tagMissingFromOptions = Boolean(rawTagId) && !tags.some((tag) => tag.id === rawTagId);

  const updateFilters = (nextTopicId: string | null, nextTagId: string | null) => {
    const next = new URLSearchParams();
    if (nextTopicId) {
      next.set('topic', nextTopicId);
    }
    if (nextTagId) {
      next.set('tag', nextTagId);
    }
    setSearchParams(next);
  };

  const handleTopicChange = (event: ChangeEvent<HTMLSelectElement>) => {
    updateFilters(event.target.value || null, rawTagId);
  };

  const handleTagChange = (event: ChangeEvent<HTMLSelectElement>) => {
    updateFilters(rawTopicId, event.target.value || null);
  };

  const handleClearFilters = () => {
    updateFilters(null, null);
  };

  const articles = dedupeArticles(articlesQuery.data);
  const isInitialLoading = articlesQuery.isPending;
  const isInitialError = articlesQuery.isError && !articlesQuery.data;
  const taxonomyError = topicsQuery.isError || tagsQuery.isError;

  return (
    <div className="aic-page-main aic-reading-column">
      <header className="aic-page-header">
        <div>
          <h1 className="aic-page-title">Articles</h1>
          <p className="aic-card-text mb-0">Tutorials, experiments and ideas from the community.</p>
        </div>
        <Link to="/articles/new" className="btn btn-primary">
          Write article
        </Link>
      </header>

      <section className="aic-card" aria-label="Article filters">
        <search aria-label="Filter articles">
          <div className="aic-article-filters">
            <FormField
              as="select"
              id="articles-topic-filter"
              name="topic"
              label="Topic"
              wrapperClassName="mb-0 aic-article-filter-field"
              value={rawTopicId ?? ''}
              onChange={handleTopicChange}
            >
              <option value="">{topicsQuery.isPending ? 'Loading topics…' : 'All topics'}</option>
              {topicMissingFromOptions && rawTopicId ? (
                <option value={rawTopicId}>Selected topic</option>
              ) : null}
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </FormField>

            <FormField
              as="select"
              id="articles-tag-filter"
              name="tag"
              label="Tag"
              wrapperClassName="mb-0 aic-article-filter-field"
              value={rawTagId ?? ''}
              onChange={handleTagChange}
            >
              <option value="">{tagsQuery.isPending ? 'Loading tags…' : 'All tags'}</option>
              {tagMissingFromOptions && rawTagId ? (
                <option value={rawTagId}>Selected tag</option>
              ) : null}
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </FormField>

            <div className="aic-article-filter-actions">
              <button
                type="button"
                className="btn aic-btn-surface btn-sm"
                onClick={handleClearFilters}
                disabled={!hasFilters}
              >
                Clear filters
              </button>
            </div>
          </div>

          {bothFiltersActive ? (
            <p className="aic-editor-hint mt-2">Showing articles matching both selected filters.</p>
          ) : null}
        </search>

        {taxonomyError ? (
          <ErrorAlert
            className="mt-3 mb-0"
            title="Filter options unavailable"
            message="Topics or tags could not be loaded. Active filter selections are kept."
            onRetry={() => {
              if (topicsQuery.isError) {
                void topicsQuery.refetch();
              }
              if (tagsQuery.isError) {
                void tagsQuery.refetch();
              }
            }}
            isRetrying={topicsQuery.isRefetching || tagsQuery.isRefetching}
          />
        ) : null}
      </section>

      {isInitialLoading ? (
        <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading articles">
          <ArticleCardSkeleton />
          <ArticleCardSkeleton />
          <ArticleCardSkeleton />
        </div>
      ) : null}

      {isInitialError ? (
        <ErrorAlert
          title="Could not load articles"
          message="Check your connection and try again."
          onRetry={() => void articlesQuery.refetch()}
          isRetrying={articlesQuery.isRefetching}
        />
      ) : null}

      {!isInitialLoading && !isInitialError && articles.length === 0 ? (
        <div className="aic-card">
          {hasFilters ? (
            <EmptyState
              title="No matching articles"
              description="No published articles match the selected topic and tag filters."
              action={
                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm"
                  onClick={handleClearFilters}
                >
                  Clear filters
                </button>
              }
            />
          ) : (
            <EmptyState
              title="No articles yet"
              description="Publish the first technical guide, experiment summary, or architecture note."
              action={
                <Link to="/articles/new" className="btn btn-primary btn-sm">
                  Write article
                </Link>
              }
            />
          )}
        </div>
      ) : null}

      {articles.length > 0 ? (
        <div className="d-flex flex-column gap-3">
          {articles.map((article) => (
            <ArticleSummaryCard key={article.id} article={article} />
          ))}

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
      ) : null}
    </div>
  );
}
