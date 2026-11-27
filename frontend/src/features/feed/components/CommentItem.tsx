import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import type { CommentResponse } from '@/types/feed';
import { createComment, deleteComment, updateComment } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { useCommentReplies } from '../hooks/feedQueries';
import { numberFormat } from '../utils/bodyLimit';
import {
  adjustPostCommentCount,
  appendCommentToInfiniteCache,
  dedupeById,
  flattenPages,
  isCommentDeleted,
  removeCommentFromInfiniteCache,
  replaceCommentInInfiniteCache,
  seedRepliesCache,
  updateCommentInInfiniteCache,
} from '../utils/cacheHelpers';
import {
  editedTooltip,
  formatPostAge,
  formatPostTimestamp,
  profilePath,
} from '../utils/postFormat';
import { CommentForm } from './CommentForm';

export interface CommentItemProps {
  postId: string;
  comment: CommentResponse;
  /** Nesting depth (0 = root comment, 1+ = replies). Indentation caps visually at depth 3. */
  depth: number;
  /** React Query key of the list holding this comment. */
  listQueryKey: QueryKey;
  /** Sync edits/anonymization/reply counts if this item also lives in a parent's local-only array. */
  onLocalUpdate?: (
    commentId: string,
    updater: (current: CommentResponse) => CommentResponse,
  ) => void;
  /** Remove from a parent's local-only replies array when deleted as a leaf. */
  onLocalRemove?: (commentId: string) => void;
  /** Notify parent when a leaf child is deleted so its `reply_count` decrements. */
  onChildLeafDeleted?: () => void;
}

/** Single comment node with collapsible oldest-first replies, inline reply, edit and delete. */
export function CommentItem({
  postId,
  comment,
  depth,
  listQueryKey,
  onLocalUpdate,
  onLocalRemove,
  onChildLeafDeleted,
}: CommentItemProps) {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const repliesRegionId = useId();
  const deletingRef = useRef(false);
  const replyButtonRef = useRef<HTMLButtonElement | null>(null);
  const editButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreEditFocusRef = useRef(false);

  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [canRetryDelete, setCanRetryDelete] = useState(true);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [localReplies, setLocalReplies] = useState<CommentResponse[]>([]);

  useEffect(() => {
    if (!editing && restoreEditFocusRef.current) {
      restoreEditFocusRef.current = false;
      editButtonRef.current?.focus();
    }
  }, [editing]);

  const repliesQuery = useCommentReplies(comment.id, repliesOpen);
  const serverReplies = flattenPages(repliesQuery.data);
  const mergedReplies = dedupeById([...serverReplies, ...localReplies]);

  const deleted = isCommentDeleted(comment);
  const author = comment.author;
  const authorName = author ? author.display_name || author.username : '';
  const isOwn = Boolean(!deleted && user && author && user.id === author.id);
  const visibleReplyCount =
    repliesQuery.isSuccess && !repliesQuery.hasNextPage
      ? mergedReplies.length
      : Math.max(comment.reply_count, mergedReplies.length);

  const updateSelfReplyCount = (delta: number) => {
    const updater = (current: CommentResponse): CommentResponse => ({
      ...current,
      reply_count: Math.max(0, current.reply_count + delta),
    });
    updateCommentInInfiniteCache(queryClient, listQueryKey, comment.id, updater);
    onLocalUpdate?.(comment.id, updater);
  };

  const handleCreateReply = async (replyBody: string) => {
    const created = await createComment(postId, { body: replyBody, parent_id: comment.id });
    const existingCache = queryClient.getQueryData(feedKeys.replies(comment.id));

    if (comment.reply_count === 0 && !existingCache && localReplies.length === 0) {
      seedRepliesCache(queryClient, comment.id, created);
    } else if (repliesQuery.data && !repliesQuery.hasNextPage) {
      appendCommentToInfiniteCache(queryClient, feedKeys.replies(comment.id), created);
    } else {
      setLocalReplies((previous) => dedupeById([...previous, created]));
    }

    updateSelfReplyCount(1);
    adjustPostCommentCount(queryClient, postId, 1);
    setRepliesOpen(true);
    setReplying(false);
    replyButtonRef.current?.focus();
  };

  const handleEdit = async (nextBody: string) => {
    const updated = await updateComment(comment.id, { body: nextBody });
    replaceCommentInInfiniteCache(queryClient, listQueryKey, updated);
    onLocalUpdate?.(comment.id, () => updated);
    restoreEditFocusRef.current = true;
    setEditing(false);
  };

  const handleDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    setCanRetryDelete(true);

    try {
      await deleteComment(comment.id);
      const hasReplies = visibleReplyCount > 0;
      if (hasReplies) {
        const deletedAt = new Date().toISOString();
        const anonymize = (current: CommentResponse): CommentResponse => ({
          ...current,
          author: null,
          body: null,
          deleted_at: deletedAt,
        });
        updateCommentInInfiniteCache(queryClient, listQueryKey, comment.id, anonymize);
        onLocalUpdate?.(comment.id, anonymize);
      } else {
        removeCommentFromInfiniteCache(queryClient, listQueryKey, comment.id);
        onLocalRemove?.(comment.id);
        onChildLeafDeleted?.();
      }
      adjustPostCommentCount(queryClient, postId, -1);
      setReplying(false);
      setEditing(false);
      setConfirmDelete(false);
    } catch (caught) {
      setConfirmDelete(false);
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
        setDeleteError(
          caught.status === 409
            ? caught.detail || 'This comment was already deleted.'
            : 'This comment is no longer available.',
        );
        setCanRetryDelete(false);
        void queryClient.invalidateQueries({ queryKey: listQueryKey });
        void queryClient.invalidateQueries({ queryKey: feedKeys.post(postId) });
      } else {
        setDeleteError('The comment was not deleted. Try again.');
        setCanRetryDelete(true);
      }
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const showRepliesToggle =
    visibleReplyCount > 0 || (repliesOpen && (repliesQuery.isPending || repliesQuery.isError));
  const hasRepliesContent =
    mergedReplies.length > 0 ||
    repliesQuery.isPending ||
    (repliesQuery.isError && !repliesQuery.data) ||
    repliesQuery.isFetchNextPageError ||
    Boolean(repliesQuery.hasNextPage);

  return (
    <li className="aic-comment-item">
      {deleted ? (
        <div className="aic-comment-placeholder">
          <span className="aic-comment-deleted-tag">[deleted]</span>
          <span className="aic-post-time" aria-hidden="true">
            ·
          </span>
          <time
            className="aic-post-time"
            dateTime={comment.created_at}
            title={formatPostTimestamp(comment.created_at)}
          >
            {formatPostAge(comment.created_at)}
          </time>
        </div>
      ) : (
        <div className="aic-comment-content">
          <div className="aic-comment-head">
            {author ? (
              <Link
                to={profilePath(author.username)}
                className="d-inline-flex flex-shrink-0"
                tabIndex={-1}
                aria-hidden="true"
              >
                <Avatar
                  name={authorName}
                  src={author.avatar_url}
                  size="sm"
                  tone="accent"
                  decorative
                />
              </Link>
            ) : null}

            <div className="aic-comment-meta">
              {author ? (
                <>
                  <Link
                    to={profilePath(author.username)}
                    className="aic-comment-author aic-post-link"
                  >
                    {authorName}
                  </Link>
                  <span className="aic-post-handle">u/{author.username}</span>
                </>
              ) : null}
              <span className="aic-post-time" aria-hidden="true">
                ·
              </span>
              <time
                className="aic-post-time"
                dateTime={comment.created_at}
                title={formatPostTimestamp(comment.created_at)}
              >
                {formatPostAge(comment.created_at)}
              </time>
              {comment.edited_at ? (
                <span className="aic-post-edited" title={editedTooltip(comment)}>
                  · edited
                </span>
              ) : null}
            </div>
          </div>

          {editing ? (
            <div className="aic-comment-inline-form">
              <CommentForm
                label="Edit comment"
                hideLabel
                initialValue={comment.body ?? ''}
                submitLabel="Save"
                submittingLabel="Saving…"
                requireChange
                autoFocus
                compact
                clearOnSuccess={false}
                onCancel={() => {
                  restoreEditFocusRef.current = true;
                  setEditing(false);
                }}
                onSubmit={handleEdit}
              />
            </div>
          ) : (
            <>
              <p className="aic-comment-body">{comment.body}</p>

              <div className="aic-comment-actions">
                {isAuthenticated ? (
                  <button
                    ref={replyButtonRef}
                    type="button"
                    className="aic-comment-action"
                    aria-label={`Reply to ${authorName}'s comment`}
                    aria-expanded={replying}
                    onClick={() => setReplying((open) => !open)}
                  >
                    Reply
                  </button>
                ) : null}

                {isOwn ? (
                  <>
                    <button
                      ref={editButtonRef}
                      type="button"
                      className="aic-comment-action"
                      aria-label="Edit comment"
                      onClick={() => {
                        setReplying(false);
                        setDeleteError(null);
                        setEditing(true);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="aic-comment-action aic-comment-action-danger"
                      aria-label="Delete comment"
                      onClick={() => {
                        setDeleteError(null);
                        setConfirmDelete(true);
                      }}
                    >
                      Delete
                    </button>
                  </>
                ) : null}
              </div>
            </>
          )}

          {deleteError ? (
            <ErrorAlert
              className="mt-2"
              message={deleteError}
              onRetry={canRetryDelete ? () => setConfirmDelete(true) : undefined}
              onDismiss={() => setDeleteError(null)}
            />
          ) : null}

          {replying ? (
            <div className="aic-comment-inline-form">
              <CommentForm
                label={`Reply to ${authorName}`}
                hideLabel
                placeholder={`Reply to ${authorName}…`}
                submitLabel="Reply"
                submittingLabel="Replying…"
                autoFocus
                compact
                clearOnSuccess
                onCancel={() => {
                  setReplying(false);
                  replyButtonRef.current?.focus();
                }}
                onSubmit={handleCreateReply}
              />
            </div>
          ) : null}
        </div>
      )}

      {showRepliesToggle ? (
        <div className="aic-comment-replies-bar">
          <button
            type="button"
            className="aic-replies-toggle"
            aria-expanded={repliesOpen}
            aria-controls={repliesRegionId}
            onClick={() => setRepliesOpen((open) => !open)}
          >
            {repliesOpen
              ? 'Hide replies'
              : visibleReplyCount === 1
                ? 'View 1 reply'
                : `View ${numberFormat.format(visibleReplyCount)} replies`}
          </button>
        </div>
      ) : null}

      {repliesOpen && hasRepliesContent ? (
        <div
          id={repliesRegionId}
          className={`aic-comment-replies ${depth >= 3 ? 'is-max-depth' : ''}`.trim()}
        >
          {repliesQuery.isPending ? (
            <div className="py-2" aria-busy="true" aria-label="Loading replies">
              <LoadingSpinner
                size="sm"
                variant="secondary"
                label="Loading replies…"
                showLabel
                inline
              />
            </div>
          ) : null}

          {repliesQuery.isError && !repliesQuery.data ? (
            <ErrorAlert
              className="my-2"
              message="Could not load replies."
              onRetry={() => void repliesQuery.refetch()}
              isRetrying={repliesQuery.isRefetching}
            />
          ) : null}

          {mergedReplies.length > 0 ? (
            <ol className="aic-comment-list aic-comment-list-nested" aria-label="Replies">
              {mergedReplies.map((reply) => (
                <CommentItem
                  key={reply.id}
                  postId={postId}
                  comment={reply}
                  depth={depth + 1}
                  listQueryKey={feedKeys.replies(comment.id)}
                  onLocalUpdate={(replyId, updater) =>
                    setLocalReplies((previous) =>
                      previous.map((item) => (item.id === replyId ? updater(item) : item)),
                    )
                  }
                  onLocalRemove={(removedId) =>
                    setLocalReplies((previous) => previous.filter((item) => item.id !== removedId))
                  }
                  onChildLeafDeleted={() => {
                    updateSelfReplyCount(-1);
                    if (visibleReplyCount <= 1 && !repliesQuery.hasNextPage) {
                      setRepliesOpen(false);
                    }
                  }}
                />
              ))}
            </ol>
          ) : null}

          {repliesQuery.isFetchNextPageError ? (
            <ErrorAlert
              className="mt-2"
              message="More replies did not load."
              onRetry={() => void repliesQuery.fetchNextPage()}
              isRetrying={repliesQuery.isFetchingNextPage}
            />
          ) : null}

          {repliesQuery.hasNextPage && !repliesQuery.isFetchNextPageError ? (
            <div className="mt-2">
              <button
                type="button"
                className="btn aic-btn-surface btn-sm"
                onClick={() => void repliesQuery.fetchNextPage()}
                disabled={repliesQuery.isFetchingNextPage}
                aria-busy={repliesQuery.isFetchingNextPage || undefined}
              >
                {repliesQuery.isFetchingNextPage ? (
                  <LoadingSpinner size="sm" variant="inherit" label="Loading…" showLabel inline />
                ) : (
                  'Load more replies'
                )}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <ConfirmModal
        isOpen={confirmDelete}
        title="Delete this comment?"
        description={
          visibleReplyCount > 0
            ? "Replies to this comment will stay visible, and this comment will show as [deleted]. This can't be undone."
            : "This comment will be permanently removed. This can't be undone."
        }
        confirmLabel="Delete comment"
        variant="danger"
        isConfirming={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleDelete()}
      />
    </li>
  );
}
