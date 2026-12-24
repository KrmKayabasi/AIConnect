import { ThreadPath } from '@/components/studio/ThreadPath';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ErrorAlert, LoadingSpinner, LoadMore, LockIcon } from '@/components/ui';
import { ISSUE_REPLY_MAX_LENGTH } from '@/config/issues';
import { ApiError } from '@shared/api/client';
import type { IssueResponse } from '@/types/issue';
import { flattenPages } from '@shared/utils/pages';
import { createReply } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { useIssueReplies } from '../hooks/issueQueries';
import { formatIssueError } from '../utils/issueFormat';
import { IssueReplyItem } from './IssueReplyItem';
import { IssueTextForm } from './IssueTextForm';

export interface IssueReplySectionProps {
  issue: IssueResponse;
  isAuthor: boolean;
}

interface PreservedReplyDraft {
  text: string;
  message: string;
}

/**
 * Threaded replies (FR-31, FR-32, FR-36, FR-38):
 * - Root replies newest first with Load more.
 * - Direct child replies oldest first with `[deleted]` placeholder support.
 * - A closed issue shows a notice instead of the composer; own-reply deletion remains active.
 */
export function IssueReplySection({ issue, isAuthor }: IssueReplySectionProps) {
  const queryClient = useQueryClient();
  const repliesQuery = useIssueReplies(issue.id);
  const [preservedDraft, setPreservedDraft] = useState<PreservedReplyDraft | null>(null);

  const isClosed = issue.status === 'closed';
  const repliesListKey = issueKeys.replies(issue.id);

  const refreshIssueAndReplies = async () => {
    // Lists elsewhere on the page only show counts: nothing here waits for them.
    void queryClient.invalidateQueries({ queryKey: issueKeys.lists() });
    void queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issue.author.id) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: issueKeys.detail(issue.id), exact: true }),
      queryClient.invalidateQueries({ queryKey: repliesListKey, exact: true }),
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

  const rootReplies = flattenPages(repliesQuery.data);

  return (
    <section className="aic-card aic-issue-section" aria-labelledby="replies-heading">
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

      {isClosed ? (
        <p className="aic-issue-closed-note" role="status" aria-label="Closed issue notice">
          <LockIcon size={18} aria-hidden="true" />
          <span>
            This issue is closed, so it takes no new replies or solutions.{' '}
            {isAuthor ? 'Reopen it to go on.' : 'Only its author can reopen it.'}
          </span>
        </p>
      ) : (
        <div className="aic-issue-form-block">
          <IssueTextForm
            label="Add a reply"
            hideLabel
            placeholder="Ask for details or share what you know"
            maxLength={ISSUE_REPLY_MAX_LENGTH}
            fieldErrorKey="body"
            rows={3}
            submitLabel="Reply"
            submittingLabel="Replying…"
            onSubmit={handleCreateRootReply}
          />
        </div>
      )}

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
        <p className="aic-issue-none">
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
                listQueryKey={repliesListKey}
                onPreserveDraft={setPreservedDraft}
              />
            ))}
          </ul>
        </ThreadPath>
      )}

      <LoadMore
        query={repliesQuery}
        errorMessage="More replies did not load."
        label="Load more replies"
        className="aic-home-more"
        errorClassName="mt-3 mb-0"
      />
    </section>
  );
}
