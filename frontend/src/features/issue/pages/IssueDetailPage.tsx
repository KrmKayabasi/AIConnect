import { SaveButton } from '@/components/studio/SaveButton';
import { useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Avatar,
  BackIcon,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  MarkdownContent,
  OwnerMenu,
} from '@/components/ui';
import { useAuth, useProfile } from '@features/account';
import { mediaImageUrls, UserRow } from '@features/feed';
import { ApiError } from '@shared/api/client';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { flattenPages } from '@shared/utils/pages';
import { profilePath } from '@shared/utils/paths';
import { formatDayTime } from '@shared/utils/date';
import type { TagResponse } from '@/types/article';
import type { UserSummary } from '@/types/feed';
import { deleteIssue, setIssueStatus } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { IssueMiniList } from '../components/IssueMiniList';
import { IssueReplySection } from '../components/IssueReplySection';
import { IssueSolutionSection } from '../components/IssueSolutionSection';
import { IssueStatusBadge } from '../components/IssueStatusBadge';
import { useIssue, useIssues } from '../hooks/issueQueries';
import {
  formatIssueEditedTooltip,
  formatIssueError,
  issueEditPath,
  issueListFilterPath,
  issuePath,
} from '../utils/issueFormat';

const RELATED_ISSUES = 3;

function BackToIssues({ children }: { children?: ReactNode }) {
  return (
    <div className="aic-issue-bar">
      <Link to="/issues" className="aic-detail-back">
        <BackIcon aria-hidden="true" />
        Issues
      </Link>
      {children}
    </div>
  );
}

function IssueDetailSkeleton() {
  return (
    <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading issue">
      <span className="aic-skeleton" style={{ width: '180px', height: '1.75rem' }} />
      <span className="aic-skeleton" style={{ width: '75%', height: '2rem' }} />
      <div className="d-flex align-items-center gap-2 mb-2">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '180px' }} />
      </div>
      <span className="aic-skeleton" style={{ width: '100%' }} />
      <span className="aic-skeleton" style={{ width: '92%' }} />
      <span className="aic-skeleton" style={{ width: '60%' }} />
    </div>
  );
}

function AskedBy({ author }: { author: UserSummary }) {
  const profile = useProfile(author.username);
  return (
    <section className="aic-card" aria-labelledby="asked-by-title">
      <div className="aic-rec-widget-header">
        <h2 id="asked-by-title" className="aic-card-title mb-0">
          Asked by
        </h2>
      </div>
      <ul className="aic-user-list">
        <UserRow
          user={{
            ...author,
            followed_by_me: profile.data?.followed_by_me ?? author.followed_by_me ?? false,
          }}
        />
      </ul>
    </section>
  );
}

function MoreInTag({ tag, issueId }: { tag: TagResponse; issueId: string }) {
  const query = useIssues({ tagId: tag.id });
  return (
    <IssueMiniList
      id="more-in-tag-title"
      title={`More in #${tag.name}`}
      issues={flattenPages(query.data)
        .filter((issue) => issue.id !== issueId)
        .slice(0, RELATED_ISSUES)}
      seeAllHref={issueListFilterPath({ tagId: tag.id, status: 'all' })}
    />
  );
}

/**
 * Issue detail (FR-31 – FR-39). Source: Paper > AIConnect > "Issues — yeni yorum": the question,
 * then its solutions with the accepted one on top, then the discussion, in one column.
 */
export function IssueDetailPage() {
  const { issueId } = useParams<{ issueId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useIssue(issueId);
  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const isPhone = useMediaQuery('(max-width: 767.98px)');

  const deletingRef = useRef(false);
  const togglingStatusRef = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const notFound = query.isError && query.error instanceof ApiError && query.error.status === 404;

  if (!query.data) {
    return (
      <div className="aic-page-grid aic-home aic-detail aic-issue">
        <div className="aic-page-main">
          <BackToIssues />
          {query.isPending ? (
            <IssueDetailSkeleton />
          ) : notFound ? (
            <EmptyState
              title="This issue isn't available"
              description="It may have been deleted by its author."
              action={
                <Link to="/issues" className="btn btn-primary btn-sm">
                  Back to issues
                </Link>
              }
            />
          ) : (
            <ErrorAlert
              title="Could not load the issue"
              message={formatIssueError(query.error, 'Check your connection and try again.')}
              onRetry={() => void query.refetch()}
              isRetrying={query.isRefetching}
            />
          )}
        </div>
      </div>
    );
  }

  const issue = query.data;
  const isClosed = issue.status === 'closed';
  const isAuthor = Boolean(user && user.id === issue.author.id);
  const authorName = issue.author.display_name || issue.author.username;
  const authorHref = profilePath(issue.author.username);
  const canChoose = isAuthor && !isClosed && !issue.accepted_solution && issue.solution_count > 0;

  const handleToggleStatus = async () => {
    if (togglingStatusRef.current) {
      return;
    }
    togglingStatusRef.current = true;
    setTogglingStatus(true);
    setActionError(null);
    const nextStatus = isClosed ? 'open' : 'closed';
    try {
      const updated = await setIssueStatus(issue.id, nextStatus);
      queryClient.setQueryData(issueKeys.detail(issue.id), updated);
      // Not awaited: the button already shows the new state, and the lists refresh behind it.
      void queryClient.invalidateQueries({ queryKey: issueKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) });
    } catch (caught) {
      setActionError(formatIssueError(caught, 'Could not update the issue status. Try again.'));
    } finally {
      togglingStatusRef.current = false;
      setTogglingStatus(false);
    }
  };

  const handleDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteIssue(issue.id);
      // Navigate before clearing detail sub-caches so the still-mounted observer never refetches 404.
      navigate('/issues', { replace: true });
      queryClient.removeQueries({ queryKey: issueKeys.detail(issue.id) });
      void queryClient.invalidateQueries({ queryKey: issueKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) });
    } catch (caught) {
      deletingRef.current = false;
      setDeleting(false);
      setConfirmDelete(false);
      setActionError(
        formatIssueError(caught, 'The issue was not deleted. Your content is intact; try again.'),
      );
    }
  };

  return (
    <div className="aic-page-grid aic-home aic-detail aic-issue">
      <div className="aic-page-main">
        <BackToIssues>
          {isAuthor ? (
            <div className="aic-issue-owner-actions">
              {!isClosed && !isPhone ? (
                <Link to={issueEditPath(issue.id)} className="aic-issue-edit">
                  Edit
                </Link>
              ) : null}
              <button
                type="button"
                className="btn aic-btn-outline"
                onClick={() => void handleToggleStatus()}
                disabled={togglingStatus}
                aria-busy={togglingStatus || undefined}
              >
                {togglingStatus
                  ? isClosed
                    ? 'Reopening…'
                    : 'Closing…'
                  : isClosed
                    ? 'Reopen issue'
                    : 'Close issue'}
              </button>
              <OwnerMenu
                label="More actions for this issue"
                noun="issue"
                path={issuePath(issue.id)}
                editPath={isPhone && !isClosed ? issueEditPath(issue.id) : undefined}
                onDelete={() => {
                  setActionError(null);
                  setConfirmDelete(true);
                }}
              />
            </div>
          ) : null}
        </BackToIssues>

        {actionError ? (
          <ErrorAlert message={actionError} onDismiss={() => setActionError(null)} />
        ) : null}

        <article className="aic-card aic-issue-question">
          <header>
            <div className="aic-issue-labels">
              <IssueStatusBadge status={issue.status} closedAt={issue.closed_at} detailed />
              {issue.tags.map((tag) => (
                <Link
                  key={tag.id}
                  to={issueListFilterPath({ tagId: tag.id })}
                  className="aic-issue-tag"
                >
                  #{tag.name}
                </Link>
              ))}
              <SaveButton kind="issue" id={issue.id} />
            </div>
            <h1 className="aic-issue-title">{issue.title}</h1>
            <div className="aic-issue-asker">
              <Avatar
                name={authorName}
                src={issue.author.avatar_url}
                size="sm"
                tone="accent"
                decorative
              />
              <p className="aic-comment-meta">
                <Link to={authorHref} className="aic-post-link aic-comment-author">
                  {authorName}
                </Link>
                <span className="aic-post-handle">@{issue.author.username}</span>
                <span className="aic-post-time">
                  <time dateTime={issue.created_at}>{formatDayTime(issue.created_at)}</time>
                  {issue.edited_at ? (
                    <span title={formatIssueEditedTooltip(issue.edited_at)}>, edited</span>
                  ) : null}
                </span>
              </p>
            </div>
          </header>
          <MarkdownContent content={issue.body_md} imageUrls={mediaImageUrls(issue.media)} />
        </article>

        <IssueSolutionSection issue={issue} />
        <IssueReplySection issue={issue} isAuthor={isAuthor} />
      </div>

      <aside className="aic-page-rail" aria-label="About this issue">
        {canChoose && isDesktop ? (
          <section className="aic-card" aria-labelledby="choose-solution-title">
            <h2 id="choose-solution-title" className="aic-card-title">
              Did one of these work?
            </h2>
            <p className="aic-issue-side-text">
              Accept it and it moves to the top for everyone who finds this later. You can change
              your choice while the issue is open.
            </p>
          </section>
        ) : null}
        {user && !isAuthor ? <AskedBy key={issue.author.id} author={issue.author} /> : null}
        {issue.tags[0] ? <MoreInTag tag={issue.tags[0]} issueId={issue.id} /> : null}
      </aside>

      <ConfirmModal
        isOpen={confirmDelete}
        title="Delete this issue?"
        description="This issue and all of its replies and proposed solutions will be permanently removed for everyone. This can't be undone."
        confirmLabel="Delete issue"
        variant="danger"
        isConfirming={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
