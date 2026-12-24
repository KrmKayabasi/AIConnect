import { ThreadPath } from '@/components/studio/ThreadPath';
import { useEffect, useMemo, useState, type Ref } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import type { CommentResponse } from '@/types/feed';
import { createComment } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { usePostComments } from '../hooks/feedQueries';
import { numberFormat } from '../utils/bodyLimit';
import {
  adjustPostCommentCount,
  dedupeById,
  flattenPages,
  prependCommentToInfiniteCache,
} from '../utils/cacheHelpers';
import { CommentForm } from './CommentForm';
import { CommentItem } from './CommentItem';

export interface CommentSectionProps {
  postId: string;
  commentCount: number;
  /** Optional ref to focus the root comment textarea from the post's Comments action pill. */
  composerRef?: Ref<HTMLTextAreaElement>;
}

export function CommentSkeleton() {
  return (
    <div className="aic-comment-skeleton" aria-hidden="true">
      <div className="d-flex align-items-center gap-2 mb-2">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '130px' }} />
      </div>
      <span className="aic-skeleton mb-2" style={{ width: '94%' }} />
      <span className="aic-skeleton" style={{ width: '62%' }} />
    </div>
  );
}

/** Post detail comments section (wireframe 08, FR-18..FR-20). */
export function CommentSection({ postId, commentCount, composerRef }: CommentSectionProps) {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const commentsQuery = usePostComments(postId);
  const [localRootComments, setLocalRootComments] = useState<CommentResponse[]>([]);

  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = commentsQuery;

  const serverComments = useMemo(() => flattenPages(commentsQuery.data), [commentsQuery.data]);
  const serverCommentIds = useMemo(
    () => new Set(serverComments.map((item) => item.id)),
    [serverComments],
  );
  // Drop local root comments once the server list carries them so a later deletion can never
  // resurrect a stale local copy.
  useEffect(() => {
    if (localRootComments.length === 0 || serverCommentIds.size === 0) {
      return;
    }
    if (localRootComments.some((item) => serverCommentIds.has(item.id))) {
      setLocalRootComments((previous) => previous.filter((item) => !serverCommentIds.has(item.id)));
    }
  }, [localRootComments, serverCommentIds]);

  // Keep locally created root comments visible while initial fetch is pending/errored, but let
  // fresh server pages own ordering and fields as soon as the comment arrives from the backend.
  const pendingLocalRootComments = localRootComments.filter(
    (item) => !serverCommentIds.has(item.id),
  );
  const comments = dedupeById([...pendingLocalRootComments, ...serverComments]);

  const handleCreateRootComment = async (body: string) => {
    const created = await createComment(postId, { body });
    if (commentsQuery.data) {
      prependCommentToInfiniteCache(queryClient, feedKeys.comments(postId), created);
    } else {
      setLocalRootComments((previous) => dedupeById([created, ...previous]));
    }
    adjustPostCommentCount(queryClient, postId, 1);
  };

  return (
    <section
      id="comments"
      className="aic-card aic-comments-section"
      aria-labelledby="comments-heading"
    >
      <header className="aic-comments-header">
        <h2 id="comments-heading" className="aic-comments-title">
          Comments
        </h2>
        <span className="aic-comments-count" aria-live="polite">
          {numberFormat.format(commentCount)}
        </span>
      </header>

      {isAuthenticated && user ? (
        <CommentForm
          label="Add a comment"
          placeholder="Write a comment…"
          submitLabel="Comment"
          submittingLabel="Commenting…"
          textareaRef={composerRef}
          clearOnSuccess
          leading={
            <Avatar
              name={user.displayName}
              initials={user.initials}
              src={user.avatarUrl}
              size="sm"
              tone="accent"
              decorative
            />
          }
          onSubmit={handleCreateRootComment}
        />
      ) : null}

      {commentsQuery.isError && !commentsQuery.data ? (
        <ErrorAlert
          className="mt-3"
          title="Could not load comments"
          message="Check your connection and try again."
          onRetry={() => void commentsQuery.refetch()}
          isRetrying={commentsQuery.isRefetching}
        />
      ) : null}

      {!commentsQuery.isPending &&
      !(commentsQuery.isError && !commentsQuery.data) &&
      comments.length === 0 &&
      !hasNextPage ? (
        <div className="mt-2">
          <EmptyState
            title="No comments yet"
            description="Start the conversation with the first comment."
          />
        </div>
      ) : null}

      {comments.length > 0 ? (
        <ThreadPath>
          <ol className="aic-comment-list mt-3" aria-label="Comments">
            {comments.map((comment) => (
              <CommentItem
                key={comment.id}
                postId={postId}
                comment={comment}
                depth={0}
                listQueryKey={feedKeys.comments(postId)}
                onLocalUpdate={(commentId, updater) =>
                  setLocalRootComments((previous) =>
                    previous.map((item) => (item.id === commentId ? updater(item) : item)),
                  )
                }
                onLocalRemove={(removedId) =>
                  setLocalRootComments((previous) =>
                    previous.filter((item) => item.id !== removedId),
                  )
                }
              />
            ))}
          </ol>
        </ThreadPath>
      ) : null}

      {commentsQuery.isPending ? (
        <div
          className="d-flex flex-column gap-3 mt-3"
          aria-busy="true"
          aria-label="Loading comments"
        >
          <CommentSkeleton />
          <CommentSkeleton />
        </div>
      ) : null}

      {nextPageFailed ? (
        <ErrorAlert
          className="mt-3"
          message="More comments did not load."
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
              'Load more comments'
            )}
          </button>
        </div>
      ) : null}
    </section>
  );
}
