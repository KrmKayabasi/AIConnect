import { ThreadLink } from '@/components/studio/ThreadPath';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, LoadingSpinner, MarkdownContent } from '@/components/ui';
import { ISSUE_REPLY_MAX_LENGTH } from '@/config/issues';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import type { IssueReplyResponse } from '@/types/issue';
import { createReply, deleteReply, updateReply } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { useIssueChildReplies } from '../hooks/issueQueries';
import {
  authorProfilePath,
  dedupeById,
  formatCountLabel,
  formatIssueDate,
  formatIssueEditedTooltip,
  formatIssueError,
  hasItemInInfiniteCache,
  isReplyDeleted,
} from '../utils/issueFormat';
import { IssueTextForm } from './IssueTextForm';

export interface IssueReplyItemProps {
  issueId: string;
  issueAuthorId: string;
  reply: IssueReplyResponse;
  isClosed: boolean;
  depth: number;
  listQueryKey: QueryKey;
  parentListQueryKey?: QueryKey;
  onPreserveDraft?: (draft: PreservedReplyDraft) => void;
}

interface PreservedReplyDraft {
  text: string;
  message: string;
}

/** Single threaded reply node with oldest-first children, `[deleted]` placeholder, edit & delete. */
export function IssueReplyItem({
  issueId,
  issueAuthorId,
  reply,
  isClosed,
  depth,
  listQueryKey,
  parentListQueryKey,
  onPreserveDraft,
}: IssueReplyItemProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const repliesRegionId = useId();
  const preservedDraftId = useId();
  const deletingRef = useRef(false);

  const [repliesOpen, setRepliesOpen] = useState(false);
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [preservedDraft, setPreservedDraft] = useState<PreservedReplyDraft | null>(null);

  const childRepliesKey = issueKeys.childReplies(reply.id);
  const childQuery = useIssueChildReplies(reply.id, repliesOpen);
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = childQuery;

  const deleted = isReplyDeleted(reply);
  const author = reply.author;
  const authorName = author ? author.display_name || author.username : '';
  const isOwn = Boolean(!deleted && user && author && user.id === author.id);

  const children = dedupeById(childQuery.data);
  const listUpdatedAt = queryClient.getQueryState(listQueryKey)?.dataUpdatedAt ?? 0;
  const childQueryState = queryClient.getQueryState(childRepliesKey);
  const hasFreshCompleteChildren =
    childQuery.isSuccess &&
    !hasNextPage &&
    !childQueryState?.isInvalidated &&
    (repliesOpen || childQuery.dataUpdatedAt >= listUpdatedAt);
  const childCount = hasFreshCompleteChildren ? children.length : reply.reply_count;

  // Collapse the nested thread panel once a completed fetch confirms zero child replies remain.
  useEffect(() => {
    if (
      repliesOpen &&
      childQuery.isSuccess &&
      !childQuery.isFetching &&
      !hasNextPage &&
      children.length === 0
    ) {
      setRepliesOpen(false);
    }
  }, [repliesOpen, childQuery.isSuccess, childQuery.isFetching, hasNextPage, children.length]);

  const invalidateThreadCaches = async (options?: { refreshOwnChildren?: boolean }) => {
    const tasks: Promise<unknown>[] = [
      queryClient.invalidateQueries({ queryKey: issueKeys.detail(issueId), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.replies(issueId), exact: true }),
      queryClient.invalidateQueries({ queryKey: listQueryKey, exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issueAuthorId) }),
    ];
    if (parentListQueryKey) {
      tasks.push(queryClient.invalidateQueries({ queryKey: parentListQueryKey, exact: true }));
    }
    if (options?.refreshOwnChildren) {
      tasks.push(queryClient.invalidateQueries({ queryKey: childRepliesKey, exact: true }));
    }
    await Promise.all(tasks);
  };

  const reconcileDeletedOwnChildren = () => {
    const presentAsPlaceholder = hasItemInInfiniteCache<IssueReplyResponse>(
      queryClient,
      listQueryKey,
      reply.id,
    );
    if (!presentAsPlaceholder) {
      // Hard-deleted leaf reply: remove its child cache rather than refetching a 404.
      queryClient.removeQueries({ queryKey: childRepliesKey, exact: true });
      return;
    }
    const existing = queryClient.getQueryCache().find({ queryKey: childRepliesKey, exact: true });
    if (existing?.isActive()) {
      void queryClient.invalidateQueries({ queryKey: childRepliesKey, exact: true });
    } else {
      void queryClient.resetQueries({ queryKey: childRepliesKey, exact: true });
    }
  };

  const reportConflictDraft = (draft: PreservedReplyDraft) => {
    if (onPreserveDraft) {
      setPreservedDraft(null);
      onPreserveDraft(draft);
    } else {
      setPreservedDraft(draft);
    }
  };

  const handleCreateChildReply = async (body: string): Promise<void | 'handled'> => {
    try {
      setActionError(null);
      setPreservedDraft(null);
      await createReply(issueId, { body, parent_id: reply.id });
      setReplying(false);
      setRepliesOpen(true);
      await invalidateThreadCaches({ refreshOwnChildren: true });
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 404)) {
        setReplying(false);
        reportConflictDraft({
          text: body,
          message: caught.detail || 'This reply or issue can no longer be modified.',
        });
        void invalidateThreadCaches();
        return 'handled';
      }
      throw caught;
    }
  };

  const handleEdit = async (body: string): Promise<void | 'handled'> => {
    try {
      setActionError(null);
      setPreservedDraft(null);
      await updateReply(reply.id, { body });
      setEditing(false);
      await invalidateThreadCaches();
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 404)) {
        setEditing(false);
        reportConflictDraft({
          text: body,
          message: caught.detail || 'This issue is closed and can no longer be edited.',
        });
        void invalidateThreadCaches();
        return 'handled';
      }
      throw caught;
    }
  };

  const showEditForm = !isClosed && !deleted && editing;

  const handleConfirmDelete = async () => {
    if (deletingRef.current || showEditForm) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteReply(reply.id);
      setConfirmDelete(false);
      await invalidateThreadCaches();
      reconcileDeletedOwnChildren();
    } catch (caught) {
      setConfirmDelete(false);
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
        await invalidateThreadCaches();
        reconcileDeletedOwnChildren();
      }
      setActionError(formatIssueError(caught, 'The reply was not deleted. Try again.'));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };
  const showReplyForm = !isClosed && !deleted && replying;

  return (
    <li className="aic-comment-item">
      {deleted ? (
        <div className="aic-comment-placeholder" aria-label="Deleted reply">
          <span className="aic-comment-deleted-tag">[deleted]</span>
          <span>·</span>
          <time dateTime={reply.created_at}>{formatIssueDate(reply.created_at)}</time>
        </div>
      ) : (
        <div className="aic-comment-content">
          <div className="aic-comment-head">
            <Avatar
              name={authorName}
              src={author?.avatar_url ?? null}
              size="sm"
              tone="accent"
              decorative
            />
            <div className="aic-comment-meta">
              {author ? (
                <Link
                  to={authorProfilePath(author.username)}
                  className="aic-post-link aic-comment-author"
                >
                  {authorName}
                </Link>
              ) : null}
              <span className="aic-post-time">
                · <time dateTime={reply.created_at}>{formatIssueDate(reply.created_at)}</time>
                {reply.edited_at ? (
                  <span title={formatIssueEditedTooltip(reply.edited_at)}> · edited</span>
                ) : null}
              </span>
            </div>
          </div>

          {showEditForm ? (
            <div className="aic-comment-inline-form">
              <IssueTextForm
                label="Edit reply"
                hideLabel
                placeholder="Update your reply in Markdown…"
                initialValue={reply.body ?? ''}
                maxLength={ISSUE_REPLY_MAX_LENGTH}
                fieldErrorKey="body"
                rows={3}
                submitLabel="Save"
                submittingLabel="Saving…"
                requireChange
                autoFocus
                compact
                clearOnSuccess={false}
                onCancel={() => setEditing(false)}
                onSubmit={handleEdit}
              />
            </div>
          ) : (
            <MarkdownContent content={reply.body ?? ''} className="mt-1" />
          )}

          <div className="aic-comment-actions">
            {!isClosed ? (
              <button
                type="button"
                className="aic-comment-action"
                aria-expanded={showReplyForm}
                aria-label={`Reply to ${authorName}`}
                disabled={editing || deleting}
                onClick={() => {
                  setActionError(null);
                  setPreservedDraft(null);
                  setReplying((open) => !open);
                }}
              >
                Reply
              </button>
            ) : null}

            {isOwn && !isClosed && !showEditForm ? (
              <button
                type="button"
                className="aic-comment-action"
                aria-label={`Edit reply by ${authorName}`}
                disabled={deleting}
                onClick={() => {
                  setActionError(null);
                  setPreservedDraft(null);
                  setReplying(false);
                  setEditing(true);
                }}
              >
                Edit
              </button>
            ) : null}

            {isOwn ? (
              <button
                type="button"
                className="aic-comment-action aic-comment-action-danger"
                aria-label={`Delete reply by ${authorName}`}
                disabled={showEditForm || deleting}
                onClick={() => {
                  setActionError(null);
                  setConfirmDelete(true);
                }}
              >
                Delete
              </button>
            ) : null}
            <ThreadLink id={reply.id} author={authorName} />
          </div>

          {showReplyForm ? (
            <div className="aic-comment-inline-form">
              <IssueTextForm
                label={`Reply to ${authorName}`}
                placeholder={`Reply to ${authorName}…`}
                maxLength={ISSUE_REPLY_MAX_LENGTH}
                fieldErrorKey="body"
                rows={3}
                submitLabel="Reply"
                submittingLabel="Replying…"
                autoFocus
                compact
                onCancel={() => setReplying(false)}
                onSubmit={handleCreateChildReply}
              />
            </div>
          ) : null}
        </div>
      )}

      {preservedDraft ? (
        <div className="aic-issue-preserved-draft mt-2">
          <ErrorAlert
            className="mb-2"
            message={preservedDraft.message}
            onDismiss={() => setPreservedDraft(null)}
          />
          <label className="aic-comment-form-label d-block mb-1" htmlFor={preservedDraftId}>
            Preserved unsent draft (read-only)
          </label>
          <textarea
            id={preservedDraftId}
            className="form-control aic-comment-textarea"
            rows={2}
            value={preservedDraft.text}
            readOnly
          />
        </div>
      ) : null}

      {actionError ? (
        <ErrorAlert
          className="mt-1 mb-0"
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      ) : null}

      {childCount > 0 || repliesOpen ? (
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
              : `Show ${formatCountLabel(childCount, 'reply', 'replies')}`}
          </button>
        </div>
      ) : null}

      {repliesOpen ? (
        <div
          id={repliesRegionId}
          className={`aic-comment-replies ${depth >= 2 ? 'is-max-depth' : ''}`.trim()}
        >
          {childQuery.isPending ? (
            <div className="py-2" aria-busy="true" aria-label="Loading child replies">
              <LoadingSpinner size="sm" label="Loading replies…" showLabel inline />
            </div>
          ) : childQuery.isError && !childQuery.data ? (
            <ErrorAlert
              message={formatIssueError(childQuery.error, 'Replies did not load.')}
              onRetry={() => void childQuery.refetch()}
              isRetrying={childQuery.isRefetching}
            />
          ) : (
            <ul className="aic-comment-list aic-comment-list-nested">
              {children.map((child) => (
                <IssueReplyItem
                  key={child.id}
                  issueId={issueId}
                  issueAuthorId={issueAuthorId}
                  reply={child}
                  isClosed={isClosed}
                  depth={depth + 1}
                  listQueryKey={childRepliesKey}
                  parentListQueryKey={listQueryKey}
                  onPreserveDraft={onPreserveDraft}
                />
              ))}
            </ul>
          )}

          {nextPageFailed ? (
            <ErrorAlert
              className="mt-2 mb-0"
              message="More replies did not load."
              onRetry={() => void fetchNextPage()}
              isRetrying={isFetchingNextPage}
            />
          ) : null}

          {hasNextPage && !nextPageFailed ? (
            <button
              type="button"
              className="aic-replies-toggle mt-2"
              onClick={() => void fetchNextPage()}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage ? 'Loading…' : 'Load more replies'}
            </button>
          ) : null}
        </div>
      ) : null}

      <ConfirmModal
        isOpen={confirmDelete}
        title="Delete this reply?"
        description="Leaf replies are removed permanently. If someone has already replied to it, it remains as a [deleted] placeholder so nested replies stay intact."
        confirmLabel="Delete reply"
        variant="danger"
        isConfirming={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </li>
  );
}
