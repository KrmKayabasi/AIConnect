import { canMove } from '@/components/motion/journeys';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, LoadingSpinner, MarkdownContent } from '@/components/ui';
import { ISSUE_SOLUTION_MAX_LENGTH } from '@/config/issues';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import type { IssueResponse, SolutionResponse } from '@/types/issue';
import {
  acceptSolution,
  clearAcceptedSolution,
  createSolution,
  deleteSolution,
  updateSolution,
} from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { useIssueSolutions } from '../hooks/issueQueries';
import {
  authorProfilePath,
  dedupeById,
  formatIssueDate,
  formatIssueEditedTooltip,
  formatIssueError,
} from '../utils/issueFormat';
import { IssueTextForm } from './IssueTextForm';

export interface IssueSolutionSectionProps {
  issue: IssueResponse;
}

interface PreservedDraft {
  text: string;
  message: string;
}

/**
 * Solutions column (board 15, FR-31, FR-33, FR-34, FR-36, FR-39):
 * - Accepted solution pinned at the top and omitted from the paged list so it never duplicates.
 * - Newest-first proposed solutions with Load more.
 * - Issue author can Accept/Replace or Clear acceptance while open.
 * - Solution authors can edit while open and delete even when closed.
 */
export function IssueSolutionSection({ issue }: IssueSolutionSectionProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const solutionsQuery = useIssueSolutions(issue.id);

  const [editingSolutionId, setEditingSolutionId] = useState<string | null>(null);
  const [solutionToDelete, setSolutionToDelete] = useState<SolutionResponse | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [preservedDraft, setPreservedDraft] = useState<PreservedDraft | null>(null);

  const deletingRef = useRef(false);
  const mutatingAcceptRef = useRef(false);

  const isClosed = issue.status === 'closed';
  const isIssueAuthor = Boolean(user && user.id === issue.author.id);
  const accepted = issue.accepted_solution;
  const landing = useRef<HTMLElement>(null);
  const stamp = useRef<{ id: string; from?: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const target = landing.current;
    const move = stamp.current;
    if (!target || !move || accepted?.id !== move.id) return;
    stamp.current = null;
    if (!canMove()) return;
    const rect = target.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= innerHeight)
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const distance = Math.min(450, Math.max(0, (move.from?.top ?? rect.top) - rect.top));
    target.animate(
      [
        { transform: 'translateY(' + distance + 'px) scale(.97)', opacity: 0.3 },
        { transform: 'translateY(-4px)', opacity: 1, offset: 0.8 },
        { transform: 'none' },
      ],
      { duration: 520, easing: 'cubic-bezier(.17,.8,.32,1)' },
    );
    target
      .querySelector('.solution-seal')
      ?.animate(
        [
          { transform: 'perspective(400px) translateZ(270px) rotate(-40deg)', opacity: 0 },
          { transform: 'scale(.78) rotate(8deg)', opacity: 1, offset: 0.64 },
          { transform: 'scale(1.15) rotate(-5deg)', offset: 0.84 },
          { transform: 'none' },
        ],
        { delay: 310, duration: 540, fill: 'backwards' },
      );
  }, [accepted?.id]);

  const isMutating = acceptingId !== null || clearing || deleting;

  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = solutionsQuery;

  const refreshIssueAndSolutions = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: issueKeys.detail(issue.id), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.solutions(issue.id), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) }),
    ]);
  };

  const handleProposeSolution = async (bodyMd: string): Promise<void | 'handled'> => {
    try {
      setActionError(null);
      setPreservedDraft(null);
      await createSolution(issue.id, { body_md: bodyMd });
      await refreshIssueAndSolutions();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setPreservedDraft({
          text: bodyMd,
          message: caught.detail || 'This issue is closed and can no longer accept new solutions.',
        });
        void refreshIssueAndSolutions();
        return 'handled';
      }
      throw caught;
    }
  };

  const handleEditSolution = async (
    solutionId: string,
    bodyMd: string,
  ): Promise<void | 'handled'> => {
    try {
      setActionError(null);
      setPreservedDraft(null);
      await updateSolution(solutionId, { body_md: bodyMd });
      setEditingSolutionId(null);
      await refreshIssueAndSolutions();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setEditingSolutionId(null);
        setPreservedDraft({
          text: bodyMd,
          message: caught.detail || 'This issue is closed and can no longer be edited.',
        });
        void refreshIssueAndSolutions();
        return 'handled';
      }
      throw caught;
    }
  };

  const handleAcceptSolution = async (solutionId: string, from?: DOMRect) => {
    if (
      mutatingAcceptRef.current ||
      deletingRef.current ||
      isClosed ||
      editingSolutionId !== null
    ) {
      return;
    }
    mutatingAcceptRef.current = true;
    setAcceptingId(solutionId);
    setActionError(null);
    try {
      const updated = await acceptSolution(issue.id, solutionId);
      stamp.current = { id: solutionId, from };
      queryClient.setQueryData<IssueResponse>(issueKeys.detail(issue.id), (prev) =>
        prev ? { ...prev, accepted_solution: updated.accepted_solution } : prev,
      );
      await queryClient.invalidateQueries({ queryKey: issueKeys.solutions(issue.id), exact: true });
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        (caught.status === 404 || caught.status === 409 || caught.status === 422)
      ) {
        void refreshIssueAndSolutions();
      }
      setActionError(formatIssueError(caught, 'Could not accept this solution. Try again.'));
    } finally {
      mutatingAcceptRef.current = false;
      setAcceptingId(null);
    }
  };

  const handleClearAccepted = async () => {
    if (
      mutatingAcceptRef.current ||
      deletingRef.current ||
      isClosed ||
      editingSolutionId !== null
    ) {
      return;
    }
    mutatingAcceptRef.current = true;
    setClearing(true);
    setActionError(null);
    try {
      await clearAcceptedSolution(issue.id);
      queryClient.setQueryData<IssueResponse>(issueKeys.detail(issue.id), (prev) =>
        prev ? { ...prev, accepted_solution: null } : prev,
      );
      await queryClient.invalidateQueries({ queryKey: issueKeys.solutions(issue.id), exact: true });
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
        void refreshIssueAndSolutions();
      }
      setActionError(formatIssueError(caught, 'Could not clear the accepted solution. Try again.'));
    } finally {
      mutatingAcceptRef.current = false;
      setClearing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!solutionToDelete || deletingRef.current || mutatingAcceptRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteSolution(solutionToDelete.id);
      if (editingSolutionId === solutionToDelete.id) {
        setEditingSolutionId(null);
      }
      setSolutionToDelete(null);
      await refreshIssueAndSolutions();
    } catch (caught) {
      setSolutionToDelete(null);
      if (caught instanceof ApiError && caught.status === 404) {
        void refreshIssueAndSolutions();
      }
      setActionError(formatIssueError(caught, 'The solution was not deleted. Try again.'));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const allSolutions = dedupeById(solutionsQuery.data);
  const pagedSolutions = accepted
    ? allSolutions.filter((solution) => solution.id !== accepted.id)
    : allSolutions;

  const renderSolutionCard = (solution: SolutionResponse, isPinnedAccepted: boolean) => {
    const authorName = solution.author.display_name || solution.author.username;
    const authorHref = authorProfilePath(solution.author.username);
    const isSolutionAuthor = Boolean(user && user.id === solution.author.id);
    const isEditing = !isClosed && editingSolutionId === solution.id;
    const editTooltip = formatIssueEditedTooltip(solution.edited_at);

    return (
      <article
        key={solution.id}
        ref={isPinnedAccepted ? landing : undefined}
        className={isPinnedAccepted ? 'aic-issue-accepted-card' : 'aic-issue-solution-item'}
        aria-label={
          isPinnedAccepted ? `Accepted solution by ${authorName}` : `Solution by ${authorName}`
        }
      >
        {isPinnedAccepted ? (
          <div className="aic-issue-accepted-head">
            <span className="aic-issue-accepted-eyebrow">
              <span className="solution-seal" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24">
                  <path
                    d="M5 12l4.5 5L19 7"
                    fill="none"
                    stroke="white"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              Accepted solution · {authorName}
            </span>
            {isIssueAuthor && !isClosed ? (
              <button
                type="button"
                className="btn aic-btn-surface btn-sm"
                aria-label="Clear accepted solution"
                onClick={() => void handleClearAccepted()}
                disabled={isMutating || editingSolutionId !== null}
                aria-busy={clearing || undefined}
              >
                {clearing ? 'Clearing…' : 'Clear'}
              </button>
            ) : null}
          </div>
        ) : null}

        <header className="aic-issue-item-head">
          <div className="aic-issue-item-author">
            <Avatar
              name={authorName}
              src={solution.author.avatar_url}
              size="sm"
              tone="accent"
              decorative
            />
            <Link to={authorHref} className="aic-post-link fw-semibold small">
              {authorName}
            </Link>
            <span className="aic-article-handle">@{solution.author.username}</span>
            <span className="aic-article-card-date">
              · <time dateTime={solution.created_at}>{formatIssueDate(solution.created_at)}</time>
              {solution.edited_at ? (
                <span className="aic-post-edited" title={editTooltip}>
                  {' '}
                  · edited
                </span>
              ) : null}
            </span>
          </div>

          <div className="aic-issue-item-actions">
            {!isPinnedAccepted && isIssueAuthor && !isClosed ? (
              <button
                type="button"
                className="btn aic-btn-surface btn-sm"
                aria-label={`Accept solution by ${authorName}`}
                onClick={(event) =>
                  void handleAcceptSolution(
                    solution.id,
                    event.currentTarget.closest('article')?.getBoundingClientRect(),
                  )
                }
                disabled={isMutating || editingSolutionId !== null}
                aria-busy={acceptingId === solution.id || undefined}
              >
                {acceptingId === solution.id ? 'Accepting…' : 'Accept'}
              </button>
            ) : null}

            {isSolutionAuthor && !isClosed && !isEditing ? (
              <button
                type="button"
                className="aic-comment-action"
                aria-label={`Edit solution by ${authorName}`}
                disabled={isMutating}
                onClick={() => {
                  setActionError(null);
                  setPreservedDraft(null);
                  setEditingSolutionId(solution.id);
                }}
              >
                Edit
              </button>
            ) : null}

            {isSolutionAuthor ? (
              <button
                type="button"
                className="aic-comment-action aic-comment-action-danger"
                aria-label={`Delete solution by ${authorName}`}
                disabled={isMutating || isEditing}
                onClick={() => {
                  setActionError(null);
                  setSolutionToDelete(solution);
                }}
              >
                Delete
              </button>
            ) : null}
          </div>
        </header>

        {isEditing ? (
          <div className="mt-2">
            <IssueTextForm
              label="Edit solution"
              placeholder="Update your proposed solution…"
              initialValue={solution.body_md}
              maxLength={ISSUE_SOLUTION_MAX_LENGTH}
              fieldErrorKey="body_md"
              rows={4}
              submitLabel="Save"
              submittingLabel="Saving…"
              requireChange
              autoFocus
              compact
              clearOnSuccess={false}
              onCancel={() => setEditingSolutionId(null)}
              onSubmit={(nextBody) => handleEditSolution(solution.id, nextBody)}
            />
          </div>
        ) : (
          <MarkdownContent content={solution.body_md} className="mt-2" />
        )}
      </article>
    );
  };

  return (
    <section className="aic-card aic-issue-panel" aria-labelledby="solutions-heading">
      <div className="aic-comments-header">
        <h2 id="solutions-heading" className="aic-comments-title">
          Solutions
        </h2>
        <span className="aic-comments-count">{issue.solution_count}</span>
      </div>

      {actionError ? (
        <ErrorAlert className="mb-3" message={actionError} onDismiss={() => setActionError(null)} />
      ) : null}

      {accepted ? <div className="mb-3">{renderSolutionCard(accepted, true)}</div> : null}

      {solutionsQuery.isPending ? (
        <div className="py-3" aria-busy="true" aria-label="Loading solutions">
          <LoadingSpinner size="sm" label="Loading solutions…" showLabel inline />
        </div>
      ) : solutionsQuery.isError && !solutionsQuery.data ? (
        <ErrorAlert
          className="mb-3"
          title="Could not load solutions"
          message={formatIssueError(solutionsQuery.error, 'Check your connection and try again.')}
          onRetry={() => void solutionsQuery.refetch()}
          isRetrying={solutionsQuery.isRefetching}
        />
      ) : pagedSolutions.length === 0 && !accepted ? (
        <p className="aic-card-text mb-3">
          {isClosed
            ? 'No solutions were proposed for this issue.'
            : 'No solutions yet. Propose the first approach below.'}
        </p>
      ) : (
        <div className="aic-issue-solution-list">
          {pagedSolutions.map((solution) => renderSolutionCard(solution, false))}
        </div>
      )}

      {nextPageFailed ? (
        <ErrorAlert
          className="mt-3 mb-0"
          message="More solutions did not load."
          onRetry={() => void fetchNextPage()}
          isRetrying={isFetchingNextPage}
        />
      ) : null}

      {hasNextPage && !nextPageFailed ? (
        <div className="d-flex justify-content-center mt-3">
          <button
            type="button"
            className="btn aic-btn-surface btn-sm"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
            aria-busy={isFetchingNextPage || undefined}
          >
            {isFetchingNextPage ? (
              <LoadingSpinner size="sm" variant="inherit" label="Loading…" showLabel inline />
            ) : (
              'Load more solutions'
            )}
          </button>
        </div>
      ) : null}

      {preservedDraft ? (
        <div className="aic-issue-preserved-draft mt-3">
          <ErrorAlert
            className="mb-2"
            message={preservedDraft.message}
            onDismiss={() => setPreservedDraft(null)}
          />
          <label className="aic-comment-form-label d-block mb-1" htmlFor="preserved-solution-draft">
            Preserved unsent solution draft (read-only)
          </label>
          <textarea
            id="preserved-solution-draft"
            className="form-control aic-comment-textarea"
            rows={4}
            value={preservedDraft.text}
            readOnly
          />
        </div>
      ) : null}

      {!isClosed ? (
        <div className="aic-issue-form-block mt-3">
          <IssueTextForm
            label="Propose a solution · Markdown"
            placeholder="Describe your approach in Markdown…"
            maxLength={ISSUE_SOLUTION_MAX_LENGTH}
            fieldErrorKey="body_md"
            rows={4}
            submitLabel="Submit solution"
            submittingLabel="Submitting…"
            onSubmit={handleProposeSolution}
          />
        </div>
      ) : null}

      <ConfirmModal
        isOpen={Boolean(solutionToDelete)}
        title="Delete this solution?"
        description={
          solutionToDelete?.is_accepted
            ? 'This is currently the accepted solution. Deleting it will leave the issue with no accepted solution.'
            : "This proposed solution will be permanently removed. This can't be undone."
        }
        confirmLabel="Delete solution"
        variant="danger"
        isConfirming={deleting}
        onCancel={() => setSolutionToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  );
}
