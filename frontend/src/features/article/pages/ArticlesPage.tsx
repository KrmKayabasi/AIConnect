import { SectionArt } from '@/components/motion/SectionArt';
import type { ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDownIcon, EmptyState, ErrorAlert, LoadingSpinner, TagIcon } from '@/components/ui';
import { useArticles, useArticleTags, useTopics } from '../hooks/articleQueries';
import { articleListFilterPath, dedupeArticles } from '../utils/articleFormat';
import { ArticleCardSkeleton, ArticleSummaryCard } from '../components/ArticleSummaryCard';

/** How many tags the side panel lists before "All tags" in the dropdown takes over. */
const RAIL_TAG_LIMIT = 16;

/**
 * Published articles (Paper R6, FR-26, FR-27, US-16): topic tabs and one tag dropdown above a
 * single list of rows, with a tag panel on the right. Topic and tag combine as an
 * intersection and live in the URL, so reload, Back and shared links keep them.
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
    Boolean(rawTopicId) && !topicsQuery.isPending && !topics.some((t) => t.id === rawTopicId);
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

  const topicTab = (id: string | null, name: string) => (
    <button
      key={id ?? 'all'}
      type="button"
      className="aic-topic-tab"
      aria-pressed={rawTopicId === id}
      onClick={() => updateFilters(id, rawTagId)}
    >
      {name}
    </button>
  );

  return (
    <div className="aic-page-grid">
      <div className="aic-page-main aic-articles-main">
        <header className="aic-page-header aic-page-header-lede section-mast">
          <SectionArt model="pages" />
          <div>
            <h1 className="aic-page-title">Articles</h1>
            <p className="aic-page-subtitle">
              Long-form write-ups: tutorials, experiments and what went wrong.
            </p>
          </div>
          <Link to="/articles/new" className="btn btn-primary">
            Write an article
          </Link>
        </header>

        <section className="aic-articles-filters" aria-label="Article filters">
          <div className="aic-articles-filter-row">
            <div className="aic-topic-tabs" role="group" aria-label="Topic">
              {topicTab(null, 'All')}
              {topicMissingFromOptions && rawTopicId
                ? topicTab(rawTopicId, 'Selected topic')
                : null}
              {topics.map((topic) => topicTab(topic.id, topic.name))}
            </div>

            <label className="aic-select-pill">
              <TagIcon size={14} aria-hidden="true" />
              <span className="visually-hidden">Tag</span>
              <select
                id="articles-tag-filter"
                name="tag"
                value={rawTagId ?? ''}
                onChange={handleTagChange}
              >
                <option value="">{tagsQuery.isPending ? 'Loading tags…' : 'Any tag'}</option>
                {tagMissingFromOptions && rawTagId ? (
                  <option value={rawTagId}>Selected tag</option>
                ) : null}
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
              <ChevronDownIcon size={14} aria-hidden="true" />
            </label>
          </div>

          {hasFilters ? (
            <p className="aic-articles-filter-note">
              {bothFiltersActive ? 'Showing articles matching both selected filters.' : null}
              <button type="button" className="aic-link-button" onClick={handleClearFilters}>
                Clear filters
              </button>
            </p>
          ) : null}

          {taxonomyError ? (
            <ErrorAlert
              className="mt-2 mb-0"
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
          <div className="aic-article-list" aria-busy="true" aria-label="Loading articles">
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
                    Write an article
                  </Link>
                }
              />
            )}
          </div>
        ) : null}

        {articles.length > 0 ? (
          <>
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
          </>
        ) : null}
      </div>

      {tags.length > 0 ? (
        <aside className="aic-page-rail" aria-label="Browse by tag">
          <section className="aic-card">
            <h2 className="aic-card-title mb-3">Browse by tag</h2>
            <ul className="aic-tag-cloud">
              {tags.slice(0, RAIL_TAG_LIMIT).map((tag) => (
                <li key={tag.id}>
                  <Link
                    to={articleListFilterPath({
                      topicId: rawTopicId,
                      tagId: rawTagId === tag.id ? null : tag.id,
                    })}
                    className="aic-tag-pill"
                    aria-current={rawTagId === tag.id ? 'true' : undefined}
                  >
                    #{tag.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      ) : null}
    </div>
  );
}
