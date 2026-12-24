import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { PilotBadge } from '@/components/motion/Mascot';
import { ErrorAlert, LoadMore, RowSkeleton, TagChip, TagPicker } from '@/components/ui';
import { SEARCH_MAX_RESULT_WINDOW } from '@/config/search';
import { useTags } from '@features/account';
import { ApiError } from '@shared/api/client';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import type { SearchType } from '@/types/search';
import { RecentSearches } from '../components/RecentSearches';
import { SearchResultRow } from '../components/SearchResultRow';
import { SearchTypeTabs } from '../components/SearchTypeTabs';
import { isSearchUnavailable, useSearch } from '../hooks/searchQueries';
import { useRecentSearches } from '@shared/utils/recentSearches';
import {
  buildSearchUrl,
  dedupeHits,
  readSearchUrl,
  resultNoun,
  searchTabId,
  typeAllowsTag,
} from '../utils/searchState';

const RESULTS_PANEL_ID = 'search-results';

const UNAVAILABLE_MESSAGE =
  'Search is unavailable right now. Try again in a moment; the rest of AI Connect keeps working.';

function tagHint(type: SearchType | null, chosen: boolean): string {
  if (chosen) {
    return 'One tag at a time.';
  }
  if (type === null) {
    return 'A tag keeps only articles and issues.';
  }
  return `Only ${resultNoun(type, 2)} with this tag.`;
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

/** `/search` without a usable keyword: the searches made before, or what search covers. */
function SearchStart({ error }: { error: string | null }) {
  const recent = useRecentSearches();
  return (
    <div className="aic-page-grid aic-home aic-search">
      <div className="aic-page-main">
        <h1 className="aic-explore-heading aic-search-start-title">Search</h1>
        {error ? <ErrorAlert message={error} /> : null}
        {recent.length > 0 ? (
          <RecentSearches searches={recent} />
        ) : (
          <p className="aic-search-start-text">
            Find posts, articles, issues, communities and people.
          </p>
        )}
      </div>
    </div>
  );
}

interface NothingFoundProps {
  type: SearchType | null;
  tagName: string | null;
  onClearTag: () => void;
  onShowAll: () => void;
}

function NothingFound({ type, tagName, onClearTag, onShowAll }: NothingFoundProps) {
  return (
    <div className="aic-search-none">
      <PilotBadge />
      <h2 className="aic-search-none-title">Nothing matches this search</h2>
      {tagName || type ? (
        <>
          <p>
            {tagName
              ? `Nothing tagged #${tagName} matches. There may be more without the tag.`
              : `No ${resultNoun(type, 2)} match. Another type may have what you need.`}
          </p>
          <div className="aic-search-none-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={tagName ? onClearTag : onShowAll}
            >
              {tagName ? 'Clear tag' : 'Search everything'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Check the spelling or try fewer words. If you are stuck on a problem, ask it and the
            community can answer.
          </p>
          <div className="aic-search-none-actions">
            <Link to="/issues/new" className="btn btn-primary">
              Open an issue
            </Link>
            <Link to="/explore" className="aic-search-text-button">
              Go to Explore
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Keyword search (FR-51, FR-52). The keyword is typed in the top bar; the URL holds the state — `/search?q=…&type=…&tag=…` — so reload, back and
 * forward restore the same results.
 */
export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { q, type, tagId, query, queryError } = readSearchUrl(searchParams);
  const showTagFilter = query !== null && typeAllowsTag(type);
  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const [pickingTag, setPickingTag] = useState(false);

  const tagsQuery = useTags(showTagFilter);
  const results = useSearch(query);

  // Enter on an unchanged keyword in the top bar (see TopbarSearch) runs the search again.
  const location = useLocation();
  const seenKey = useRef(location.key);
  const { refetch } = results;
  useEffect(() => {
    if (seenKey.current === location.key) {
      return;
    }
    seenKey.current = location.key;
    if ((location.state as { searchAgain?: boolean } | null)?.searchAgain) {
      void refetch();
    }
  }, [location.key, location.state, refetch]);

  const recent = useRecentSearches().filter((search) => search !== q);

  const update = (next: { type?: SearchType | null; tagId?: string | null }) => {
    setSearchParams(buildSearchUrl({ q, type, tagId, ...next }));
  };

  // The tag goes with types that have no tags, so the page never sends a request that 422s.
  const handleTypeChange = (nextType: SearchType | null) => {
    update({ type: nextType, tagId: typeAllowsTag(nextType) ? tagId : null });
  };

  const clearTag = () => update({ tagId: null });

  if (query === null) {
    return <SearchStart error={queryError} />;
  }

  const tags = tagsQuery.data ?? [];
  const selectedTag = tagId
    ? (tags.find((tag) => tag.id === tagId) ?? { id: tagId, name: 'Selected tag' })
    : null;

  const pages = results.data?.pages;
  const lastPage = pages?.[pages.length - 1];
  const hits = dedupeHits(pages);
  const total = lastPage?.total ?? 0;
  const nothingFound = lastPage !== undefined && hits.length === 0 && !results.hasNextPage;
  const initialError = results.isError && !results.data ? results.error : null;
  const reachedWindow =
    lastPage !== undefined &&
    !results.hasNextPage &&
    lastPage.page * lastPage.size < lastPage.total;

  // Kept while a tag is chosen, so an empty list never hides the reason for it.
  const canPickTag = showTagFilter && (!nothingFound || tagId !== null);

  const tagPicker = (
    <section className="aic-search-tag">
      <TagPicker
        id="search-tag-filter"
        name="tag"
        label="Narrow by tag"
        allTags={tags}
        selectedTags={selectedTag ? [selectedTag] : []}
        minTags={0}
        maxTags={1}
        isLoading={tagsQuery.isPending}
        hint={tagHint(type, selectedTag !== null)}
        placeholder="Find a tag"
        onAddTag={(tag) => {
          setPickingTag(false);
          update({ tagId: tag.id });
        }}
        onRemoveTag={clearTag}
      />
      {tagsQuery.isError ? (
        <ErrorAlert
          className="mt-2 mb-0"
          variant="warning"
          message="Tags could not be loaded."
          onRetry={() => void tagsQuery.refetch()}
          isRetrying={tagsQuery.isRefetching}
        />
      ) : null}
    </section>
  );

  return (
    <div className="aic-page-grid aic-home aic-search">
      <div className="aic-page-main">
        <header className="aic-search-head">
          <h1 className="aic-explore-heading aic-search-query">{q}</h1>
          <p className="aic-search-summary" aria-live="polite">
            {lastPage ? (
              total === 0 ? (
                'No results'
              ) : (
                <>
                  {`${total.toLocaleString('en-US')} ${resultNoun(type, total)}`}
                  {selectedTag ? (
                    <>
                      {' with '}
                      <strong>#{selectedTag.name}</strong>
                    </>
                  ) : null}
                  {total > 1 ? ', best match first' : null}
                </>
              )
            ) : null}
          </p>
          <SearchTypeTabs value={type} panelId={RESULTS_PANEL_ID} onChange={handleTypeChange} />
          {canPickTag && !isDesktop ? (
            <div className="aic-search-tag-toggle">
              {selectedTag ? (
                <TagChip name={selectedTag.name} onRemove={clearTag} />
              ) : (
                <button
                  type="button"
                  className="aic-search-text-button"
                  aria-expanded={pickingTag}
                  onClick={() => setPickingTag((open) => !open)}
                >
                  {pickingTag ? 'Cancel' : 'Add a tag'}
                </button>
              )}
            </div>
          ) : null}
        </header>

        {canPickTag && !isDesktop && pickingTag && !selectedTag ? tagPicker : null}

        <div
          id={RESULTS_PANEL_ID}
          role="tabpanel"
          aria-labelledby={searchTabId(type)}
          className="aic-row-list aic-search-results"
        >
          {results.isPending ? (
            <div aria-busy="true" aria-label="Loading results">
              <RowSkeleton rows={4} round={type !== null && type !== 'community'} />
            </div>
          ) : null}

          {initialError ? <PilotBadge anger={1} /> : null}
          {initialError ? (
            isSearchUnavailable(initialError) ? (
              <>
                <ErrorAlert
                  title="Search unavailable"
                  message={UNAVAILABLE_MESSAGE}
                  onRetry={() => void results.refetch()}
                  isRetrying={results.isRefetching}
                />
                <Link to="/" className="aic-search-text-button">
                  Back to home feed
                </Link>
              </>
            ) : (
              <ErrorAlert
                title="Search failed"
                message={failureMessage(initialError)}
                onRetry={canRetry(initialError) ? () => void results.refetch() : undefined}
                isRetrying={results.isRefetching}
              />
            )
          ) : null}

          {nothingFound ? (
            <NothingFound
              type={type}
              tagName={selectedTag?.name ?? null}
              onClearTag={clearTag}
              onShowAll={() => handleTypeChange(null)}
            />
          ) : null}

          {hits.map((hit) => (
            <SearchResultRow key={`${hit.type}:${hit.id}`} hit={hit} singleType={type !== null} />
          ))}

          {lastPage ? (
            <LoadMore
              query={results}
              errorMessage="More results did not load."
              errorTitle={isSearchUnavailable(results.error) ? 'Search unavailable' : undefined}
              className="aic-home-more"
            />
          ) : null}

          {reachedWindow ? (
            <p className="aic-search-window">
              Only the first {SEARCH_MAX_RESULT_WINDOW.toLocaleString('en-US')} results can be
              shown. Refine the search to see others.
            </p>
          ) : null}
        </div>
      </div>

      {isDesktop && (canPickTag || recent.length > 0) ? (
        <aside className="aic-page-rail" aria-label="Search tools">
          {canPickTag ? tagPicker : null}
          <RecentSearches searches={recent} />
        </aside>
      ) : null}
    </div>
  );
}
