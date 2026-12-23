import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { hashKey, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import type { CommentResponse, PostResponse } from '@/types/feed';
import { createComment, deleteComment, updateComment } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { useCommentReplies } from '../hooks/feedQueries';
import { numberFormat } from '../utils/bodyLimit';
import {
  adjustPostCommentCount,
  appendCommentToInfiniteCache,
  dedupeById,
  flattenPages,
  hasCommentInInfiniteCache,
  isCommentDeleted,
  patchPostInCaches,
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
  /** Marks this member's comments with an Author label. */
  postAuthorId?: string;
  comment: CommentResponse;
  /**
   * Who a reply answers, e.g. "@mira". Set when the parent is not the comment right above, since
   * replies are not indented: a line joins the avatars instead.
   */
  replyingTo?: string;
  /** React Query key of the list holding this comment. */
  listQueryKey: QueryKey;
  /** React Query key of the parent comment's list so deleting a reply syncs its `reply_count`. */
  parentListQueryKey?: QueryKey;
  /** Sync edits/reply counts if this item also lives in a parent's local-only array. */
  onLocalUpdate?: (
    commentId: string,
    updater: (current: CommentResponse) => CommentResponse,
  ) => void;
  /** Remove from a parent's local-only array once the server list has been refreshed after delete. */
  onLocalRemove?: (commentId: string) => void;
}

/**
 * Reconcile a comment's own replies cache after delete:
 * - hard-deleted (absent from refreshed list): remove cache so no 404 refetch fires.
 * - anonymized (present in refreshed list): invalidate if actively expanded so live replies
 *   refresh in place, or reset if collapsed so stale cached pages cannot hide/miscount new replies
 *   and re-expanding always fetches fresh from the server.
 */
function reconcileOwnRepliesCache(
  queryClient: QueryClient,
  commentId: string,
  presentInList: boolean,
): void {
  const repliesKey = feedKeys.replies(commentId);
  if (!presentInList) {
    queryClient.removeQueries({ queryKey: repliesKey, exact: true });
    return;
  }
  const query = queryClient.getQueryCache().find({ queryKey: repliesKey, exact: true });
  if (query?.isActive()) {
    void queryClient.invalidateQueries({ queryKey: repliesKey, exact: true });
  } else {
    void queryClient.resetQueries({ queryKey: repliesKey, exact: true });
  }
}

/** Single comment node with collapsible oldest-first replies, inline reply, edit and delete. */
export function CommentItem({
  postId,
  postAuthorId,
  comment,
  replyingTo,
  listQueryKey,
  parentListQueryKey,
  onLocalUpdate,
  onLocalRemove,
}: CommentItemProps) {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const repliesRegionId = useId();
  const deletingRef = useRef(false);
  const syncingAfterDeleteRef = useRef(false);
  const postCountSyncedRef = useRef(false);
  const postCountFallbackAppliedRef = useRef(false);
  const pendingDeleteFallbackRef = useRef(true);
  const deletedListUpdateCountRef = useRef(0);
  const listQueryKeyRef = useRef(listQueryKey);
  const parentListQueryKeyRef = useRef(parentListQueryKey);
  const onLocalRemoveRef = useRef(onLocalRemove);
  const replyButtonRef = useRef<HTMLButtonElement | null>(null);
  const editButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreEditFocusRef = useRef(false);

  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletedPendingSync, setDeletedPendingSync] = useState(false);
  const [syncingAfterDelete, setSyncingAfterDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [canRetryDelete, setCanRetryDelete] = useState(true);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [localReplies, setLocalReplies] = useState<CommentResponse[]>([]);

  const listQueryHash = hashKey(listQueryKey);

  useEffect(() => {
    listQueryKeyRef.current = listQueryKey;
    parentListQueryKeyRef.current = parentListQueryKey;
    onLocalRemoveRef.current = onLocalRemove;
  }, [listQueryKey, parentListQueryKey, onLocalRemove]);

  useEffect(() => {
    if (!editing && restoreEditFocusRef.current) {
      restoreEditFocusRef.current = false;
      editButtonRef.current?.focus();
    }
  }, [editing]);

  const repliesQuery = useCommentReplies(comment.id, repliesOpen);
  const serverReplies = useMemo(() => flattenPages(repliesQuery.data), [repliesQuery.data]);
  const mergedReplies = dedupeById([...serverReplies, ...localReplies]);

  // Drop local replies once the server replies cache contains them so a later deletion can never
  // resurrect a stale local copy.
  useEffect(() => {
    if (localReplies.length === 0 || serverReplies.length === 0) {
      return;
    }
    const serverIds = new Set(serverReplies.map((item) => item.id));
    if (localReplies.some((item) => serverIds.has(item.id))) {
      setLocalReplies((previous) => previous.filter((item) => !serverIds.has(item.id)));
    }
  }, [localReplies, serverReplies]);

  // Collapse the replies panel once a completed server fetch confirms zero replies remain.
  useEffect(() => {
    if (
      repliesOpen &&
      repliesQuery.isSuccess &&
      !repliesQuery.isFetching &&
      !repliesQuery.hasNextPage &&
      mergedReplies.length === 0
    ) {
      setRepliesOpen(false);
    }
  }, [
    repliesOpen,
    repliesQuery.isSuccess,
    repliesQuery.isFetching,
    repliesQuery.hasNextPage,
    mergedReplies.length,
  ]);

  // If `listQueryKey` recovers via another path (e.g., CommentSection's Retry, a parent's Retry,
  // or a sibling delete) while this comment is awaiting post-delete sync, reconcile immediately
  // so local-only entries are dropped instead of staying stuck as ghosts.
  useEffect(() => {
    if (!deletedPendingSync) {
      return;
    }
    let reconciled = false;

    const reconcileFromExternalRefresh = () => {
      if (reconciled || syncingAfterDeleteRef.current) {
        return;
      }
      const currentListKey = listQueryKeyRef.current;
      const state = queryClient.getQueryState(currentListKey);
      if (
        !state ||
        state.status !== 'success' ||
        state.dataUpdateCount <= deletedListUpdateCountRef.current
      ) {
        return;
      }

      reconciled = true;
      onLocalRemoveRef.current?.(comment.id);
      const presentInList = hasCommentInInfiniteCache(queryClient, currentListKey, comment.id);
      reconcileOwnRepliesCache(queryClient, comment.id, presentInList);
      if (presentInList) {
        setDeletedPendingSync(false);
        setDeleteError(null);
      }

      if (!postCountSyncedRef.current) {
        void queryClient
          .invalidateQueries(
            { queryKey: feedKeys.post(postId), exact: true },
            { throwOnError: true },
          )
          .then(() => {
            postCountSyncedRef.current = true;
            const refreshedPost = queryClient.getQueryData<PostResponse>(feedKeys.post(postId));
            if (refreshedPost) {
              patchPostInCaches(queryClient, postId, (post) => ({
                ...post,
                comment_count: refreshedPost.comment_count,
              }));
            }
          })
          .catch(() => {
            // Preserve post error state (including 404); ignore transient background failures.
          });
      }

      const currentParentListKey = parentListQueryKeyRef.current;
      if (currentParentListKey) {
        void queryClient.invalidateQueries({ queryKey: currentParentListKey, exact: true });
      }
    };

    reconcileFromExternalRefresh();

    return queryClient.getQueryCache().subscribe((event) => {
      if (event.query.queryHash === listQueryHash && event.type === 'updated') {
        reconcileFromExternalRefresh();
      }
    });
  }, [deletedPendingSync, queryClient, listQueryHash, comment.id, postId]);

  const deleted = isCommentDeleted(comment);
  const author = comment.author;
  const authorName = author ? author.display_name || author.username : '';
  const isOwn = Boolean(!deleted && user && author && user.id === author.id);
  const listUpdatedAt = queryClient.getQueryState(listQueryKey)?.dataUpdatedAt ?? 0;
  const repliesQueryState = queryClient.getQueryState(feedKeys.replies(comment.id));
  const hasFreshCompleteReplies =
    repliesQuery.isSuccess &&
    !repliesQuery.hasNextPage &&
    !repliesQueryState?.isInvalidated &&
    (repliesOpen || repliesQuery.dataUpdatedAt > listUpdatedAt);
  const visibleReplyCount = hasFreshCompleteReplies
    ? mergedReplies.length
    : repliesOpen
      ? Math.max(comment.reply_count, mergedReplies.length)
      : Math.max(comment.reply_count, localReplies.length);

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

  const syncPostCountFromServer = (
    postResult: PromiseSettledResult<unknown>,
    applyFallbackDecrement: boolean,
  ) => {
    if (postResult.status === 'fulfilled') {
      postCountSyncedRef.current = true;
      const refreshedPost = queryClient.getQueryData<PostResponse>(feedKeys.post(postId));
      if (refreshedPost) {
        patchPostInCaches(queryClient, postId, (post) => ({
          ...post,
          comment_count: refreshedPost.comment_count,
        }));
      }
      return;
    }

    // Never overwrite a 404 error via setQueryData — PostDetailPage relies on it to show
    // "This post isn't available".
    const postError = postResult.reason ?? queryClient.getQueryState(feedKeys.post(postId))?.error;
    if (postError instanceof ApiError && postError.status === 404) {
      return;
    }

    if (
      applyFallbackDecrement &&
      !postCountSyncedRef.current &&
      !postCountFallbackAppliedRef.current
    ) {
      postCountFallbackAppliedRef.current = true;
      adjustPostCommentCount(queryClient, postId, -1);
    }
  };

  /**
   * Reconcile caches against the backend after DELETE /comments/{id} (204) or 404/409.
   * Never guesses leaf removal vs `[deleted]` anonymization from client-side `visibleReplyCount`.
   */
  const syncAfterDelete = async (applyPostCountFallback: boolean): Promise<boolean> => {
    const [listResult, postResult] = await Promise.allSettled([
      queryClient.invalidateQueries(
        { queryKey: listQueryKey, exact: true },
        { throwOnError: true },
      ),
      queryClient.invalidateQueries(
        { queryKey: feedKeys.post(postId), exact: true },
        { throwOnError: true },
      ),
      parentListQueryKey
        ? queryClient.invalidateQueries(
            { queryKey: parentListQueryKey, exact: true },
            { throwOnError: true },
          )
        : Promise.resolve(),
    ]);

    syncPostCountFromServer(postResult, applyPostCountFallback);

    if (listResult.status === 'rejected') {
      return false;
    }

    onLocalRemove?.(comment.id);
    reconcileOwnRepliesCache(
      queryClient,
      comment.id,
      hasCommentInInfiniteCache(queryClient, listQueryKey, comment.id),
    );

    return true;
  };

  const handleDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    postCountSyncedRef.current = false;
    postCountFallbackAppliedRef.current = false;
    setDeleting(true);
    setDeleteError(null);
    setCanRetryDelete(true);

    let applyPostCountFallback = true;
    let conflictOrGoneMessage: string | null = null;

    try {
      await deleteComment(comment.id);
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
        applyPostCountFallback = false;
        conflictOrGoneMessage =
          caught.status === 409
            ? caught.detail || 'This comment was already deleted.'
            : 'This comment is no longer available.';
      } else {
        setConfirmDelete(false);
        deletingRef.current = false;
        setDeleting(false);
        setDeleteError('The comment was not deleted. Try again.');
        setCanRetryDelete(true);
        return;
      }
    }

    setReplying(false);
    setEditing(false);
    pendingDeleteFallbackRef.current = applyPostCountFallback;
    deletedListUpdateCountRef.current =
      queryClient.getQueryState(listQueryKey)?.dataUpdateCount ?? 0;

    const synced = await syncAfterDelete(applyPostCountFallback);
    setConfirmDelete(false);
    deletingRef.current = false;
    setDeleting(false);

    if (!synced) {
      setDeletedPendingSync(true);
      setDeleteError(
        conflictOrGoneMessage ?? 'Comment deleted, but the thread could not be refreshed.',
      );
      setCanRetryDelete(false);
    } else if (conflictOrGoneMessage) {
      setDeleteError(conflictOrGoneMessage);
      setCanRetryDelete(false);
    }
  };

  const handleRetryDeleteSync = async () => {
    if (syncingAfterDeleteRef.current) {
      return;
    }
    syncingAfterDeleteRef.current = true;
    setSyncingAfterDelete(true);
    try {
      const synced = await syncAfterDelete(pendingDeleteFallbackRef.current);
      if (synced) {
        setDeletedPendingSync(false);
        setDeleteError(null);
      }
    } finally {
      syncingAfterDeleteRef.current = false;
      setSyncingAfterDelete(false);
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

  // The toggle sits beside Reply; a deleted comment or an open edit form has no action row.
  const actionsShown = !deleted && !editing && !deletedPendingSync;
  const repliesToggle = showRepliesToggle ? (
    <button
      type="button"
      className="aic-replies-toggle"
      aria-expanded={repliesOpen}
      aria-controls={repliesRegionId}
      onClick={() => {
        if (
          !repliesOpen &&
          repliesQuery.isSuccess &&
          repliesQuery.dataUpdatedAt <= listUpdatedAt &&
          mergedReplies.length !== comment.reply_count
        ) {
          void queryClient.invalidateQueries({
            queryKey: feedKeys.replies(comment.id),
            exact: true,
          });
        }
        setRepliesOpen((open) => !open);
      }}
    >
      {repliesOpen
        ? 'Hide replies'
        : visibleReplyCount === 1
          ? 'View 1 reply'
          : `View ${numberFormat.format(visibleReplyCount)} replies`}
    </button>
  ) : null;

  return (
    <li className="aic-comment-item">
      <div className="aic-comment-row">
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
                    {author.id === postAuthorId ? (
                      <span className="aic-comment-author-label">Author</span>
                    ) : null}
                    <span className="aic-post-handle">@{author.username}</span>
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

            {replyingTo ? (
              <p className="aic-comment-replying-to">Replying to {replyingTo}</p>
            ) : null}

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

                {!deletedPendingSync ? (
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

                    {repliesToggle}
                  </div>
                ) : null}
              </>
            )}

            {deleteError ? (
              <ErrorAlert
                className="mt-2"
                variant={deletedPendingSync ? 'warning' : 'danger'}
                message={deleteError}
                onRetry={
                  deletedPendingSync
                    ? () => void handleRetryDeleteSync()
                    : canRetryDelete
                      ? () => setConfirmDelete(true)
                      : undefined
                }
                retryLabel={deletedPendingSync ? 'Refresh' : 'Retry'}
                isRetrying={deletedPendingSync ? syncingAfterDelete : false}
                onDismiss={deletedPendingSync ? undefined : () => setDeleteError(null)}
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

        {actionsShown ? null : repliesToggle ? (
          <div className="aic-comment-replies-bar">{repliesToggle}</div>
        ) : null}
      </div>

      {repliesOpen && hasRepliesContent ? (
        <div id={repliesRegionId} className="aic-comment-replies">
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
              {mergedReplies.map((reply, index) => (
                <CommentItem
                  key={reply.id}
                  postId={postId}
                  postAuthorId={postAuthorId}
                  comment={reply}
                  replyingTo={
                    index === 0 ? undefined : author ? `@${author.username}` : 'a deleted comment'
                  }
                  listQueryKey={feedKeys.replies(comment.id)}
                  parentListQueryKey={listQueryKey}
                  onLocalUpdate={(replyId, updater) =>
                    setLocalReplies((previous) =>
                      previous.map((item) => (item.id === replyId ? updater(item) : item)),
                    )
                  }
                  onLocalRemove={(removedId) =>
                    setLocalReplies((previous) => previous.filter((item) => item.id !== removedId))
                  }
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
            : "This comment will be permanently removed. If someone has replied, it will show as [deleted] instead. This can't be undone."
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
