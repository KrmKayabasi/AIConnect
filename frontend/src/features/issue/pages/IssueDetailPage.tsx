import { SaveButton } from '@/components/studio/SaveButton';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, EmptyState, ErrorAlert, MarkdownContent } from '@/components/ui';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import { deleteIssue, setIssueStatus } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { IssueReplySection } from '../components/IssueReplySection';
import { IssueSolutionSection } from '../components/IssueSolutionSection';
import { IssueStatusBadge } from '../components/IssueStatusBadge';
import { useIssue } from '../hooks/issueQueries';
import {
  authorProfilePath,
  formatIssueEditedTooltip,
  formatIssueError,
  formatIssueTimestamp,
  issueEditPath,
  issueListFilterPath,
} from '../utils/issueFormat';

function IssueDetailSkeleton() {
  return (
    <div className="aic-card" aria-busy="true" aria-label="Loading issue">
      <span className="aic-skeleton mb-3" style={{ width: '90px', height: '1.25rem' }} />
      <span className="aic-skeleton mb-3" style={{ width: '75%', height: '1.75rem' }} />
      <div className="d-flex align-items-center gap-2 mb-4">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '180px' }} />
      </div>
      <span className="aic-skeleton mb-2" style={{ width: '100%' }} />
      <span className="aic-skeleton mb-2" style={{ width: '92%' }} />
      <span className="aic-skeleton" style={{ width: '60%' }} />
    </div>
  );
}

/**
 * Issue detail view (board 15, FR-31 – FR-39):
 * description, tags, close/reopen lifecycle, solutions with acceptance highlighting,
 * and threaded replies with `[deleted]` placeholders.
 */
export function IssueDetailPage() {
  const { issueId } = useParams<{ issueId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useIssue(issueId);

  const deletingRef = useRef(false);
  const togglingStatusRef = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (query.isPending) {
    return (
      <div className="aic-page-main aic-issue-detail-shell">
        <div className="mb-2">
          <Link to="/issues" className="aic-pill aic-pill-sm">
            ← Back to issues
          </Link>
        </div>
        <IssueDetailSkeleton />
      </div>
    );
  }

  const notFound = query.isError && query.error instanceof ApiError && query.error.status === 404;

  if (notFound) {
    return (
      <div className="aic-page-main aic-reading-width">
        <div className="aic-card">
          <EmptyState
            title="This issue isn't available"
            description="It may have been deleted by its author."
            action={
              <Link to="/issues" className="btn btn-primary btn-sm">
                Back to issues
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  if (!query.data) {
    return (
      <div className="aic-page-main aic-reading-width">
        <ErrorAlert
          title="Could not load the issue"
          message={formatIssueError(query.error, 'Check your connection and try again.')}
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      </div>
    );
  }

  const issue = query.data;
  const isClosed = issue.status === 'closed';
  const isAuthor = Boolean(user && user.id === issue.author.id);
  const authorName = issue.author.display_name || issue.author.username;
  const authorHref = authorProfilePath(issue.author.username);
  const editedTooltip = formatIssueEditedTooltip(issue.edited_at);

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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: issueKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) }),
      ]);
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
    <div className="aic-page-main aic-issue-detail-shell">
      <div className="d-flex align-items-center justify-content-between gap-2">
        <Link to="/issues" className="aic-pill aic-pill-sm">
          ← Back to issues
        </Link>
      </div>

      {actionError ? (
        <ErrorAlert message={actionError} onDismiss={() => setActionError(null)} />
      ) : null}

      <article className="aic-card aic-article-detail">
        <header className="aic-article-detail-head">
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <IssueStatusBadge status={issue.status} />
            {issue.tags.map((tag) => (
              <Link
                key={tag.id}
                to={issueListFilterPath({ tagId: tag.id })}
                className="aic-tag aic-tag-link"
              >
                {tag.name}
              </Link>
            ))}
            <SaveButton kind="issue" id={issue.id} />
          </div>

          <h1 className="aic-article-detail-title">{issue.title}</h1>

          <div className="aic-article-detail-bar">
            <div className="aic-article-detail-author">
              <Link
                to={authorHref}
                className="d-inline-flex flex-shrink-0"
                tabIndex={-1}
                aria-hidden="true"
              >
                <Avatar
                  name={authorName}
                  src={issue.author.avatar_url}
                  size="md"
                  tone="accent"
                  decorative
                />
              </Link>
              <div className="min-w-0">
                <div className="d-flex flex-wrap align-items-baseline gap-2">
                  <Link to={authorHref} className="aic-post-link fw-semibold">
                    {authorName}
                  </Link>
                  <span className="aic-article-handle">@{issue.author.username}</span>
                </div>
                <p className="aic-article-detail-meta">
                  <span>
                    Opened{' '}
                    <time dateTime={issue.created_at}>
                      {formatIssueTimestamp(issue.created_at)}
                    </time>
                  </span>
                  {issue.edited_at ? (
                    <span className="aic-post-edited" title={editedTooltip}>
                      {' '}
                      · edited
                    </span>
                  ) : null}
                  {issue.closed_at ? (
                    <span>
                      {' '}
                      · closed{' '}
                      <time dateTime={issue.closed_at}>
                        {formatIssueTimestamp(issue.closed_at)}
                      </time>
                    </span>
                  ) : null}
                </p>
              </div>
            </div>

            {isAuthor ? (
              <div className="aic-article-detail-actions">
                {!isClosed ? (
                  <Link to={issueEditPath(issue.id)} className="btn aic-btn-surface btn-sm">
                    Edit
                  </Link>
                ) : null}

                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm"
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

                <button
                  type="button"
                  className="btn aic-btn-danger-soft btn-sm"
                  onClick={() => {
                    setActionError(null);
                    setConfirmDelete(true);
                  }}
                >
                  Delete
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <hr className="aic-article-divider" />

        <MarkdownContent content={issue.body_md} />
      </article>

      {isClosed ? (
        <section
          className="aic-card aic-issue-closed-banner"
          role="status"
          aria-label="Closed issue notice"
        >
          <div>
            <p className="fw-semibold mb-1">Discussion is read-only</p>
            <p className="aic-card-text mb-0">
              This issue is closed, so new replies, proposed solutions, solution acceptance, and
              edits are disabled. You can still delete your own content
              {isAuthor ? ', or reopen the issue to resume discussion.' : '.'}
            </p>
          </div>
          {isAuthor ? (
            <button
              type="button"
              className="btn aic-btn-surface btn-sm flex-shrink-0"
              onClick={() => void handleToggleStatus()}
              disabled={togglingStatus}
            >
              {togglingStatus ? 'Reopening…' : 'Reopen issue'}
            </button>
          ) : null}
        </section>
      ) : null}

      <div className="aic-issue-columns">
        <IssueSolutionSection issue={issue} />
        <IssueReplySection issue={issue} />
      </div>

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
