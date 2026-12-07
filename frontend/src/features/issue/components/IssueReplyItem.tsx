import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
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
  isReplyDeleted,
} from '../utils/issueFormat';
import { IssueTextForm } from './IssueTextForm';

export interface IssueReplyItemProps {
  issueId: string;
  issueAuthorId: string;
  reply: IssueReplyResponse;
  isClosed: boolean;
  depth: number;
  parentReplyId?: string | null;
}

/** Single threaded reply node with oldest-first children, `[deleted]` placeholder, edit & delete. */
export function IssueReplyItem({
  issueId,
  issueAuthorId,
  reply,
  isClosed,
  depth,
  parentReplyId = null,
}: IssueReplyItemProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const repliesRegionId = useId();
  const deletingRef = useRef(false);

  const [repliesOpen, setRepliesOpen] = useState(false);
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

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

  const syncIssueAndThread = async () => {
    const tasks: Promise<unknown>[] = [
      queryClient.invalidateQueries({ queryKey: issueKeys.detail(issueId), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.replies(issueId), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.childReplies(reply.id), exact: true }),
      queryClient.invalidateQueries({ queryKey: issueKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(issueAuthorId) }),
    ];
    if (parentReplyId) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: issueKeys.childReplies(parentReplyId),
          exact: true,
        }),
      );
    }
    await Promise.all(tasks);
  };

  const handleCreateChildReply = async (body: string) => {
    await createReply(issueId, { body, parent_id: reply.id });
    setReplying(false);
    setRepliesOpen(true);
    await syncIssueAndThread();
  };

  const handleEdit = async (body: string) => {
    await updateReply(reply.id, { body });
    setEditing(false);
    await syncIssueAndThread();
  };

  const handleConfirmDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteReply(reply.id);
      setConfirmDelete(false);
      await syncIssueAndThread();
    } catch (caught) {
      setConfirmDelete(false);
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
        await syncIssueAndThread();
      }
      setActionError(formatIssueError(caught, 'The reply was not deleted. Try again.'));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const children = dedupeById(childQuery.data);
  const childCount = childQuery.isSuccess && !hasNextPage ? children.length : reply.reply_count;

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

          {editing ? (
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
                onConflict={() => {
                  setEditing(false);
                  void syncIssueAndThread();
                }}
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
                onClick={() => {
                  setActionError(null);
                  setReplying((open) => !open);
                }}
              >
                Reply
              </button>
            ) : null}

            {isOwn && !isClosed && !editing ? (
              <button
                type="button"
                className="aic-comment-action"
                onClick={() => {
                  setActionError(null);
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
                onClick={() => {
                  setActionError(null);
                  setConfirmDelete(true);
                }}
              >
                Delete
              </button>
            ) : null}
          </div>

          {!isClosed && replying ? (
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
                onConflict={() => {
                  setReplying(false);
                  void syncIssueAndThread();
                }}
                onSubmit={handleCreateChildReply}
              />
            </div>
          ) : null}
        </div>
      )}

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
              message="Replies did not load."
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
                  parentReplyId={reply.id}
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
