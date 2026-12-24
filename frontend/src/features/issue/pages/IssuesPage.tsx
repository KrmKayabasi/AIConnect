import { SectionArt } from '@/components/motion/SectionArt';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  EmptyState,
  ErrorAlert,
  LoadMore,
  PlusIcon,
  RowSkeleton,
  Select,
  TagChip,
} from '@/components/ui';
import { useAuth, useProfile } from '@features/account';
import type { IssueListStatus } from '@/types/issue';
import { flattenPages } from '@shared/utils/pages';
import { IssueMiniList } from '../components/IssueMiniList';
import { IssueRow } from '../components/IssueRow';
import { useIssues, useIssueTags, useUserIssues } from '../hooks/issueQueries';
import { formatIssueError, issueListFilterPath, readIssueListStatus } from '../utils/issueFormat';

const STATUS_CHIPS: ReadonlyArray<{ status: IssueListStatus; label: string }> = [
  { status: 'open', label: 'Open' },
  { status: 'closed', label: 'Closed' },
  { status: 'all', label: 'All' },
];

const OWN_ISSUES = 3;

function OwnIssues({ userId }: { userId: string }) {
  const query = useUserIssues(userId);
  return (
    <IssueMiniList
      id="own-issues-title"
      title="Your issues"
      issues={flattenPages(query.data).slice(0, OWN_ISSUES)}
      seeAllHref="/profile/issues"
      showStatus
    />
  );
}

interface InterestTagsProps {
  username: string;
  tagId: string | null;
  onSelect: (tagId: string | null) => void;
}

function InterestTags({ username, tagId, onSelect }: InterestTagsProps) {
  const interests = useProfile(username).data?.interest_tags;
  if (!interests) {
    return null;
  }
  return (
    <section className="aic-card" aria-labelledby="issue-interests-title">
      <div className="aic-rec-widget-header">
        <h2 id="issue-interests-title" className="aic-card-title mb-0">
          Issues in your interests
        </h2>
      </div>
      {interests.length > 0 ? (
        <div className="aic-issue-interests">
          {interests.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className="aic-chip"
              aria-pressed={tag.id === tagId}
              onClick={() => onSelect(tag.id === tagId ? null : tag.id)}
            >
              {tag.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="aic-issue-side-text">
          <Link to="/explore">Choose your interests</Link> and they show up here as filters.
        </p>
      )}
    </section>
  );
}

/**
 * Technical issues (FR-30, FR-40). Source: Paper > AIConnect > "Issues — yeni yorum". The URL
 * keeps the filters: `?tag=` and `?status=closed|all`; without a status the list shows the open
 * issues, the ones that wait for an answer.
 */
export function IssuesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tagId = searchParams.get('tag')?.trim() || null;
  const status = readIssueListStatus(searchParams.get('status'));

  const tagsQuery = useIssueTags();
  const issuesQuery = useIssues({ tagId, status: status === 'all' ? null : status });

  const tags = tagsQuery.data ?? [];
  const tagName = tagId ? (tags.find((tag) => tag.id === tagId)?.name ?? 'Selected tag') : null;

  const update = (next: { tagId?: string | null; status?: IssueListStatus }) => {
    const path = issueListFilterPath({ tagId, status, ...next });
    setSearchParams(new URLSearchParams(path.split('?')[1] ?? ''));
  };

  // The tag list and the chosen tag swap places, so keyboard focus moves to the new control.
  const tagFilterRef = useRef<HTMLDivElement>(null);
  const tagChangedHere = useRef(false);
  const setTagHere = (next: string | null) => {
    tagChangedHere.current = true;
    update({ tagId: next });
  };
  useEffect(() => {
    if (tagChangedHere.current) {
      tagChangedHere.current = false;
      tagFilterRef.current?.querySelector<HTMLElement>('button, select')?.focus();
    }
  }, [tagId]);

  const issues = flattenPages(issuesQuery.data);
  // A filtered list shows the tag it was filtered by.
  const filterTag = new Set(tagId ? [tagId] : []);
  const newIssue = (
    <Link to="/issues/new" className="btn btn-primary aic-issues-new">
      <PlusIcon size={18} strokeWidth={2.25} aria-hidden="true" />
      New issue
    </Link>
  );

  return (
    <div className="aic-page-grid aic-home">
      <div className="aic-page-main">
        <header className="aic-page-header section-mast">
          <SectionArt model="question" />
          <div>
            <h1 className="aic-page-title">Issues</h1>
            <p className="aic-card-text mb-0">Questions and proposed solutions from members.</p>
          </div>
          {newIssue}
        </header>

        <div className="aic-issues-filters">
          <div className="aic-issues-status" role="group" aria-label="Status">
            {STATUS_CHIPS.map((chip) => (
              <button
                key={chip.status}
                type="button"
                className="aic-chip"
                aria-pressed={chip.status === status}
                onClick={() => update({ status: chip.status })}
              >
                {chip.label}
              </button>
            ))}
          </div>
          <div ref={tagFilterRef} className="aic-issues-tag">
            {tagName ? (
              <TagChip name={tagName} onRemove={() => setTagHere(null)} />
            ) : (
              <Select
                id="issues-tag-filter"
                aria-label="Tag"
                value=""
                onChange={(event) => setTagHere(event.target.value || null)}
              >
                <option value="">All tags</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
        </div>

        {tagsQuery.isError ? (
          <ErrorAlert
            title="Filter tags unavailable"
            message="Tags could not be loaded. Active filter selections are kept."
            onRetry={() => void tagsQuery.refetch()}
            isRetrying={tagsQuery.isRefetching}
          />
        ) : null}

        {issuesQuery.isPending ? (
          <div className="aic-row-list" aria-busy="true" aria-label="Loading issues">
            <RowSkeleton rows={5} short />
          </div>
        ) : null}

        {issuesQuery.isError && !issuesQuery.data ? (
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

        {issuesQuery.data && issues.length === 0 && !issuesQuery.hasNextPage ? (
          <div className="aic-card">
            {tagId || status !== 'all' ? (
              <EmptyState
                title={
                  status === 'all'
                    ? `No issues with #${tagName}`
                    : `No ${status} issues${tagName ? ` with #${tagName}` : ''}`
                }
                description={
                  tagId
                    ? 'Take the tag off, or ask the first question yourself.'
                    : status === 'open'
                      ? 'Every question so far is closed.'
                      : 'No question has been closed yet.'
                }
                action={
                  <button
                    type="button"
                    className="btn aic-btn-surface btn-sm"
                    onClick={() => update({ tagId: null, status: tagId ? status : 'all' })}
                  >
                    {tagId ? 'Clear tag' : 'Show all issues'}
                  </button>
                }
              />
            ) : (
              <EmptyState
                title="No issues yet"
                description="Ask a technical question so the community can discuss and propose solutions."
              />
            )}
          </div>
        ) : null}

        {issues.length > 0 ? (
          <div className="d-flex flex-column gap-3" role="region" aria-label="Issue list">
            <div className="aic-row-list">
              {issues.map((issue) => (
                <IssueRow key={issue.id} issue={issue} preferredTagIds={filterTag} />
              ))}
            </div>
            <LoadMore query={issuesQuery} errorMessage="More issues did not load." />
          </div>
        ) : null}
      </div>

      {user ? (
        <aside className="aic-page-rail" aria-label="Your issues and interests">
          <OwnIssues userId={user.id} />
          <InterestTags
            username={user.username}
            tagId={tagId}
            onSelect={(next) => update({ tagId: next })}
          />
        </aside>
      ) : null}
    </div>
  );
}
