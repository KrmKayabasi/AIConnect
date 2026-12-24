import { canMove } from '@/components/motion/journeys';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Avatar,
  CheckIcon,
  ConfirmModal,
  ErrorAlert,
  LoadingSpinner,
  LoadMore,
  MarkdownContent,
} from '@/components/ui';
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
import { profilePath } from '@shared/utils/paths';
import { flattenPages } from '@shared/utils/pages';
import { formatDay } from '@shared/utils/date';
import { issueKeys } from '../api/queryKeys';
import { useIssueSolutions } from '../hooks/issueQueries';
import { formatIssueEditedTooltip, formatIssueError } from '../utils/issueFormat';
import { IssueTextForm } from './IssueTextForm';

export interface IssueSolutionSectionProps {
  issue: IssueResponse;
}

interface PreservedDraft {
  text: string;
  message: string;
}

/**
 * Solutions (FR-31, FR-33, FR-34, FR-36, FR-39):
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

  const refreshIssueAndSolutions = async () => {
    // Lists elsewhere on the page only show counts: nothing here waits for them.
    void queryClient.invalidateQueries({ queryKey: issueKeys.lists() });
    void queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: issueKeys.detail(issue.id), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.solutions(issue.id), exact: true }),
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

  const allSolutions = flattenPages(solutionsQuery.data);
  const pagedSolutions = accepted
    ? allSolutions.filter((solution) => solution.id !== accepted.id)
    : allSolutions;

  const renderSolutionCard = (solution: SolutionResponse, isPinnedAccepted: boolean) => {
    const authorName = solution.author.display_name || solution.author.username;
    const authorHref = profilePath(solution.author.username);
    const isSolutionAuthor = Boolean(user && user.id === solution.author.id);
    const isEditing = !isClosed && editingSolutionId === solution.id;
    const editTooltip = formatIssueEditedTooltip(solution.edited_at);

    const canAccept = !isPinnedAccepted && isIssueAuthor && !isClosed;

    return (
      <article
        key={solution.id}
        ref={isPinnedAccepted ? landing : undefined}
        className={`aic-issue-solution ${isPinnedAccepted ? 'is-accepted' : ''}`.trim()}
        aria-label={
          isPinnedAccepted ? `Accepted solution by ${authorName}` : `Solution by ${authorName}`
        }
      >
        {isPinnedAccepted ? (
          <div className="aic-issue-accepted-head">
            <p>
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
              {isIssueAuthor ? 'Accepted by you' : 'Accepted by the author'}
            </p>
            {isIssueAuthor && !isClosed ? (
              <button
                type="button"
                className="aic-comment-action"
                aria-label="Clear accepted solution"
                onClick={() => void handleClearAccepted()}
                disabled={isMutating || editingSolutionId !== null}
                aria-busy={clearing || undefined}
              >
                {clearing ? 'Undoing…' : 'Undo'}
              </button>
            ) : null}
          </div>
        ) : null}

        <header className="aic-issue-solution-head">
          <Avatar
            name={authorName}
            src={solution.author.avatar_url}
            size="sm"
            tone="accent"
            decorative
          />
          <p className="aic-comment-meta">
            <Link to={authorHref} className="aic-post-link aic-comment-author">
              {authorName}
            </Link>
            <span className="aic-post-handle">@{solution.author.username}</span>
            <span className="aic-post-time">
              <time dateTime={solution.created_at}>{formatDay(solution.created_at)}</time>
              {solution.edited_at ? <span title={editTooltip}>, edited</span> : null}
            </span>
          </p>
          {canAccept ? (
            <button
              type="button"
              className="btn aic-btn-accept"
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
              <CheckIcon size={16} strokeWidth={2.5} aria-hidden="true" />
              {acceptingId === solution.id ? 'Accepting…' : 'Accept'}
            </button>
          ) : null}
        </header>

        <div className="aic-issue-solution-body">
          {isEditing ? (
            <IssueTextForm
              label="Edit solution"
              hideLabel
              placeholder="Update your proposed solution…"
              initialValue={solution.body_md}
              maxLength={ISSUE_SOLUTION_MAX_LENGTH}
              fieldErrorKey="body_md"
              rows={4}
              submitLabel="Save"
              submittingLabel="Saving…"
              requireChange
              autoFocus
              clearOnSuccess={false}
              onCancel={() => setEditingSolutionId(null)}
              onSubmit={(nextBody) => handleEditSolution(solution.id, nextBody)}
            />
          ) : (
            <MarkdownContent content={solution.body_md} />
          )}

          {isSolutionAuthor ? (
            <div className="aic-comment-actions">
              {!isClosed && !isEditing ? (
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
            </div>
          ) : null}
        </div>
      </article>
    );
  };

  return (
    <section className="aic-card aic-issue-section" aria-labelledby="solutions-heading">
      <div className="aic-comments-header">
        <h2 id="solutions-heading" className="aic-comments-title">
          Solutions
        </h2>
        <span className="aic-comments-count">{issue.solution_count}</span>
      </div>

      {actionError ? (
        <ErrorAlert className="mb-3" message={actionError} onDismiss={() => setActionError(null)} />
      ) : null}

      {accepted ? renderSolutionCard(accepted, true) : null}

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
        <p className="aic-issue-none">
          {isClosed
            ? 'No solutions were proposed for this issue.'
            : 'No solutions yet. Propose the first approach below.'}
        </p>
      ) : (
        pagedSolutions.map((solution) => renderSolutionCard(solution, false))
      )}

      <LoadMore
        query={solutionsQuery}
        errorMessage="More solutions did not load."
        label="Load more solutions"
        className="aic-home-more"
        errorClassName="mt-3 mb-0"
      />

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
        <div className="aic-issue-form-block">
          <IssueTextForm
            label="Propose a solution"
            hideLabel
            placeholder="Know a fix? Write it so someone can try it."
            hint="Markdown works here"
            maxLength={ISSUE_SOLUTION_MAX_LENGTH}
            fieldErrorKey="body_md"
            rows={3}
            submitLabel="Propose solution"
            submittingLabel="Proposing…"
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
