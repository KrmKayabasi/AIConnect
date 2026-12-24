import { ScopePilot } from '@/components/motion/Scout';
import { SectionArt } from '@/components/motion/SectionArt';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorAlert, LoadingSpinner, TagPicker } from '@/components/ui';
import { SEARCH_MAX_RESULT_WINDOW } from '@/config/search';
import { useTags } from '@features/account';
import { ApiError } from '@shared/api/client';
import type { SearchType } from '@/types/search';
import { SearchForm } from '../components/SearchForm';
import { SearchResultCard, SearchResultSkeleton } from '../components/SearchResultCard';
import { SearchTypeTabs } from '../components/SearchTypeTabs';
import { isSearchUnavailable, useSearch } from '../hooks/searchQueries';
import {
  buildSearchUrl,
  dedupeHits,
  readSearchUrl,
  searchTabId,
  typeAllowsTag,
} from '../utils/searchState';

const RESULTS_PANEL_ID = 'search-results';

const UNAVAILABLE_MESSAGE =
  'Search is unavailable right now. Try again in a moment; the rest of AI Connect keeps working.';

function tagHint(type: SearchType | null): string {
  if (type === 'article') {
    return 'Only articles with this tag.';
  }
  if (type === 'issue') {
    return 'Only issues with this tag.';
  }
  return 'A tag limits the results to articles and issues.';
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 422) {
    return Object.values(error.fieldErrors)[0] ?? error.detail;
  }
  return 'Check your connection and try again.';
}

function canRetry(error: unknown): boolean {
  return !(error instanceof ApiError && error.status >= 400 && error.status < 500);
}

/**
 * Keyword search (board 20, FR-51, FR-52). The URL holds the state —
 * `/search?q=…&type=…&tag=…` — so reload, back and forward restore the same results.
 */
export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { q, type, tagId, query, queryError } = readSearchUrl(searchParams);
  const showTagFilter = typeAllowsTag(type);

  const tagsQuery = useTags(showTagFilter);
  const results = useSearch(query);
  const { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = results;

  const update = (next: { q?: string; type?: SearchType | null; tagId?: string | null }) => {
    setSearchParams(buildSearchUrl({ q, type, tagId, ...next }));
  };

  const handleSubmit = (nextQuery: string) => {
    if (nextQuery === q && query) {
      void results.refetch();
      return;
    }
    update({ q: nextQuery });
  };

  // The tag goes with types that have no tags, so the page never sends a request that 422s.
  const handleTypeChange = (nextType: SearchType | null) => {
    update({ type: nextType, tagId: typeAllowsTag(nextType) ? tagId : null });
  };

  const clearTag = () => update({ tagId: null });

  const tags = tagsQuery.data ?? [];
  const selectedTag = tagId
    ? (tags.find((tag) => tag.id === tagId) ?? { id: tagId, name: 'Selected tag' })
    : null;

  const pages = results.data?.pages;
  const lastPage = pages?.[pages.length - 1];
  const hits = dedupeHits(pages);
  const total = lastPage?.total ?? 0;
  const isLoading = query !== null && results.isPending;
  const initialError = query !== null && results.isError && !results.data ? results.error : null;
  const reachedWindow =
    lastPage !== undefined && !hasNextPage && lastPage.page * lastPage.size < lastPage.total;

  return (
    <div className="aic-page-main aic-search-page">
      <header className="aic-page-header section-mast">
        <SectionArt model="lens" />
        <div>
          <h1 className="aic-page-title">Search</h1>
          <p className="aic-card-text mb-0">
            Find posts, reading material, communities and people.
          </p>
        </div>
      </header>

      <section className="aic-card aic-search-controls" aria-label="Search options">
        <SearchForm key={q} initialQuery={q} initialError={queryError} onSubmit={handleSubmit} />

        <SearchTypeTabs value={type} panelId={RESULTS_PANEL_ID} onChange={handleTypeChange} />

        {showTagFilter ? (
          <div className="aic-search-tag-filter">
            <TagPicker
              id="search-tag-filter"
              name="tag"
              label="Filter by tag"
              allTags={tags}
              selectedTags={selectedTag ? [selectedTag] : []}
              minTags={0}
              maxTags={1}
              isLoading={tagsQuery.isPending}
              hint={tagHint(type)}
              placeholder="Pick a tag…"
              onAddTag={(tag) => update({ tagId: tag.id })}
              onRemoveTag={clearTag}
            />
            {tagsQuery.isError ? (
              <ErrorAlert
                variant="warning"
                message="Tags could not be loaded."
                onRetry={() => void tagsQuery.refetch()}
                isRetrying={tagsQuery.isRefetching}
              />
            ) : null}
          </div>
        ) : null}
      </section>

      <div
        id={RESULTS_PANEL_ID}
        role="tabpanel"
        aria-labelledby={searchTabId(type)}
        className="aic-search-results"
      >
        {query === null ? (
          <EmptyState
            title="Search AI Connect"
            description="Enter a keyword to find posts, articles, issues, communities and people."
          />
        ) : null}

        {isLoading ? (
          <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading results">
            <SearchResultSkeleton />
            <SearchResultSkeleton />
            <SearchResultSkeleton />
          </div>
        ) : null}

        {Boolean(initialError) && <ScopePilot broken />}
        {initialError ? (
          isSearchUnavailable(initialError) ? (
            <div className="d-flex flex-column gap-2">
              <ErrorAlert
                title="Search unavailable"
                message={UNAVAILABLE_MESSAGE}
                onRetry={() => void results.refetch()}
                isRetrying={results.isRefetching}
              />
              <Link to="/" className="aic-search-back-link">
                Back to home feed
              </Link>
            </div>
          ) : (
            <ErrorAlert
              title="Search failed"
              message={failureMessage(initialError)}
              onRetry={canRetry(initialError) ? () => void results.refetch() : undefined}
              isRetrying={results.isRefetching}
            />
          )
        ) : null}

        {lastPage ? (
          <>
            <div className="aic-search-summary">
              <p className="mb-0 fw-semibold" aria-live="polite">
                {total.toLocaleString('en-US')} {total === 1 ? 'result' : 'results'}
              </p>
              {hits.length > 0 ? <span className="aic-card-text">Sorted by relevance</span> : null}
            </div>

            {hits.length === 0 && !hasNextPage ? (
              <div className="aic-card">
                <EmptyState
                  icon={<ScopePilot />}
                  title="No results"
                  description={
                    tagId
                      ? 'Change the query or clear the tag.'
                      : 'Change the query or try another type.'
                  }
                  action={
                    tagId ? (
                      <button
                        type="button"
                        className="btn aic-btn-surface btn-sm"
                        onClick={clearTag}
                      >
                        Clear tag
                      </button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                {hits.map((hit) => (
                  <SearchResultCard key={`${hit.type}:${hit.id}`} hit={hit} />
                ))}
              </div>
            )}

            {isFetchNextPageError ? (
              <ErrorAlert
                title={isSearchUnavailable(results.error) ? 'Search unavailable' : undefined}
                message="More results did not load."
                onRetry={() => void fetchNextPage()}
                isRetrying={isFetchingNextPage}
              />
            ) : null}

            {hasNextPage && !isFetchNextPageError ? (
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

            {reachedWindow ? (
              <p className="aic-card-text text-center mb-0">
                Only the first {SEARCH_MAX_RESULT_WINDOW.toLocaleString('en-US')} results can be
                shown. Refine the search to see others.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
