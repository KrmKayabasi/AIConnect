import { SectionArt } from '@/components/motion/SectionArt';
import type { ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorAlert, FormField, LoadingSpinner, RowSkeleton } from '@/components/ui';
import type { IssueStatus } from '@/types/issue';
import { IssueRow } from '../components/IssueRow';
import { useIssues, useIssueTags } from '../hooks/issueQueries';
import { dedupeById, formatIssueError } from '../utils/issueFormat';

function normalizeStatus(raw: string | null): IssueStatus | null {
  if (raw === 'open' || raw === 'closed') {
    return raw;
  }
  return null;
}

/**
 * Technical issues list with URL-persisted tag + status filters and cursor
 * pagination (board 14, FR-30, FR-40).
 */
export function IssuesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTagId = searchParams.get('tag')?.trim() || null;
  const rawStatus = normalizeStatus(searchParams.get('status')?.trim() ?? null);

  const tagsQuery = useIssueTags();
  const issuesQuery = useIssues({ tagId: rawTagId, status: rawStatus });

  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = issuesQuery;

  const tags = tagsQuery.data ?? [];
  const hasFilters = Boolean(rawTagId || rawStatus);
  const tagMissingFromOptions = Boolean(rawTagId) && !tags.some((tag) => tag.id === rawTagId);

  const updateFilters = (nextTagId: string | null, nextStatus: IssueStatus | null) => {
    const next = new URLSearchParams();
    if (nextTagId) {
      next.set('tag', nextTagId);
    }
    if (nextStatus) {
      next.set('status', nextStatus);
    }
    setSearchParams(next);
  };

  const handleTagChange = (event: ChangeEvent<HTMLSelectElement>) => {
    updateFilters(event.target.value || null, rawStatus);
  };

  const handleStatusChange = (event: ChangeEvent<HTMLSelectElement>) => {
    updateFilters(rawTagId, normalizeStatus(event.target.value || null));
  };

  const handleClearFilters = () => {
    updateFilters(null, null);
  };

  const issues = dedupeById(issuesQuery.data);
  // A filtered list shows the tag it was filtered by.
  const filterTag = new Set(rawTagId ? [rawTagId] : []);
  const isInitialLoading = issuesQuery.isPending;
  const isInitialError = issuesQuery.isError && !issuesQuery.data;

  return (
    <div className="aic-page-main aic-reading-column">
      <header className="aic-page-header section-mast">
        <SectionArt model="question" />
        <div>
          <h1 className="aic-page-title">Issues</h1>
          <p className="aic-card-text mb-0">Questions and proposed solutions from members.</p>
        </div>
        <Link to="/issues/new" className="btn btn-primary">
          Open issue
        </Link>
      </header>

      <section className="aic-card" aria-label="Issue filters">
        <search aria-label="Filter issues">
          <div className="aic-article-filters">
            <FormField
              as="select"
              id="issues-tag-filter"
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

            <FormField
              as="select"
              id="issues-status-filter"
              name="status"
              label="Status"
              wrapperClassName="mb-0 aic-article-filter-field"
              value={rawStatus ?? ''}
              onChange={handleStatusChange}
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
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
        </search>

        {tagsQuery.isError ? (
          <ErrorAlert
            className="mt-3 mb-0"
            title="Filter tags unavailable"
            message="Tags could not be loaded. Active filter selections are kept."
            onRetry={() => void tagsQuery.refetch()}
            isRetrying={tagsQuery.isRefetching}
          />
        ) : null}
      </section>

      {isInitialLoading ? (
        <div className="aic-row-list" aria-busy="true" aria-label="Loading issues">
          <RowSkeleton rows={4} short />
        </div>
      ) : null}

      {isInitialError ? (
        <ErrorAlert
          title="Could not load issues"
          message={formatIssueError(
            issuesQuery.error,
            'Check your connection and try again with your filters intact.',
          )}
          onRetry={() => void issuesQuery.refetch()}
          isRetrying={issuesQuery.isRefetching}
        />
      ) : null}

      {!isInitialLoading && !isInitialError && issues.length === 0 ? (
        <div className="aic-card">
          {hasFilters ? (
            <EmptyState
              title="No issues match these filters"
              description="Try clearing the tag or status filter to view all technical issues."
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
              title="No issues yet"
              description="Ask a technical question so the community can discuss and propose solutions."
              action={
                <Link to="/issues/new" className="btn btn-primary btn-sm">
                  Open issue
                </Link>
              }
            />
          )}
        </div>
      ) : null}

      {issues.length > 0 ? (
        <div className="d-flex flex-column gap-3" aria-label="Issue list">
          <div className="aic-row-list">
            {issues.map((issue) => (
              <IssueRow key={issue.id} issue={issue} preferredTagIds={filterTag} />
            ))}
          </div>

          {nextPageFailed ? (
            <ErrorAlert
              message="More issues did not load."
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
