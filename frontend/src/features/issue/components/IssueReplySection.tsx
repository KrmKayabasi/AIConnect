import { ThreadPath } from '@/components/studio/ThreadPath';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ErrorAlert, LoadingSpinner } from '@/components/ui';
import { ISSUE_REPLY_MAX_LENGTH } from '@/config/issues';
import { ApiError } from '@shared/api/client';
import type { IssueResponse } from '@/types/issue';
import { createReply } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { useIssueReplies } from '../hooks/issueQueries';
import { dedupeById, formatIssueError } from '../utils/issueFormat';
import { IssueReplyItem } from './IssueReplyItem';
import { IssueTextForm } from './IssueTextForm';

export interface IssueReplySectionProps {
  issue: IssueResponse;
}

interface PreservedReplyDraft {
  text: string;
  message: string;
}

/**
 * Threaded replies column (board 15, FR-31, FR-32, FR-36, FR-38):
 * - Root replies newest first with Load more.
 * - Direct child replies oldest first with `[deleted]` placeholder support.
 * - Reply composer hidden when issue is closed; own-reply deletion remains active.
 */
export function IssueReplySection({ issue }: IssueReplySectionProps) {
  const queryClient = useQueryClient();
  const repliesQuery = useIssueReplies(issue.id);
  const [preservedDraft, setPreservedDraft] = useState<PreservedReplyDraft | null>(null);

  const isClosed = issue.status === 'closed';
  const repliesListKey = issueKeys.replies(issue.id);
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = repliesQuery;

  const refreshIssueAndReplies = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: issueKeys.detail(issue.id), exact: true }),
      queryClient.invalidateQueries({ queryKey: repliesListKey, exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) }),
    ]);
  };

  const handleCreateRootReply = async (body: string): Promise<void | 'handled'> => {
    try {
      setPreservedDraft(null);
      await createReply(issue.id, { body });
      await refreshIssueAndReplies();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setPreservedDraft({
          text: body,
          message: caught.detail || 'This issue is closed and can no longer accept new replies.',
        });
        void refreshIssueAndReplies();
        return 'handled';
      }
      throw caught;
    }
  };

  const rootReplies = dedupeById(repliesQuery.data);

  return (
    <section className="aic-card aic-issue-panel" aria-labelledby="replies-heading">
      <div className="aic-comments-header">
        <h2 id="replies-heading" className="aic-comments-title">
          Replies
        </h2>
        <span className="aic-comments-count">{issue.reply_count}</span>
      </div>

      {preservedDraft ? (
        <div className="aic-issue-preserved-draft mb-3">
          <ErrorAlert
            className="mb-2"
            message={preservedDraft.message}
            onDismiss={() => setPreservedDraft(null)}
          />
          <label className="aic-comment-form-label d-block mb-1" htmlFor="preserved-root-reply">
            Preserved unsent reply draft (read-only)
          </label>
          <textarea
            id="preserved-root-reply"
            className="form-control aic-comment-textarea"
            rows={3}
            value={preservedDraft.text}
            readOnly
          />
        </div>
      ) : null}

      {!isClosed ? (
        <div className="mb-3">
          <IssueTextForm
            label="Add a reply · Markdown"
            placeholder="Share a follow-up question or diagnostic note…"
            maxLength={ISSUE_REPLY_MAX_LENGTH}
            fieldErrorKey="body"
            rows={3}
            submitLabel="Reply"
            submittingLabel="Replying…"
            onSubmit={handleCreateRootReply}
          />
        </div>
      ) : null}

      {repliesQuery.isPending ? (
        <div className="py-3" aria-busy="true" aria-label="Loading replies">
          <LoadingSpinner size="sm" label="Loading replies…" showLabel inline />
        </div>
      ) : repliesQuery.isError && !repliesQuery.data ? (
        <ErrorAlert
          message={formatIssueError(repliesQuery.error, 'Could not load replies.')}
          onRetry={() => void repliesQuery.refetch()}
          isRetrying={repliesQuery.isRefetching}
        />
      ) : rootReplies.length === 0 ? (
        <p className="aic-card-text mb-0">
          {isClosed
            ? 'No replies were posted on this issue.'
            : 'No replies yet. Start the discussion above.'}
        </p>
      ) : (
        <ThreadPath>
          <ul className="aic-comment-list" aria-label="Issue reply thread">
            {rootReplies.map((reply) => (
              <IssueReplyItem
                key={reply.id}
                issueId={issue.id}
                issueAuthorId={issue.author.id}
                reply={reply}
                isClosed={isClosed}
                depth={0}
                listQueryKey={repliesListKey}
                onPreserveDraft={setPreservedDraft}
              />
            ))}
          </ul>
        </ThreadPath>
      )}

      {nextPageFailed ? (
        <ErrorAlert
          className="mt-3 mb-0"
          message="More replies did not load."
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
              'Load more replies'
            )}
          </button>
        </div>
      ) : null}
    </section>
  );
}
