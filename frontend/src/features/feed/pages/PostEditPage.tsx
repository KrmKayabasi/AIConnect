import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import {
  AiAssistantPanel,
  aiKeys,
  useComposerAi,
  type ComposerAiController,
} from '@features/ai-assistant';
import { ApiError } from '@shared/api/client';
import type { PostResponse } from '@/types/feed';
import { deletePost, updatePost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { BodyCounter } from '../components/BodyCounter';
import { LockedMediaStrip } from '../components/MediaStrip';
import { usePost } from '../hooks/feedQueries';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { isPostBodyTooLong, postBodyLimitMessage } from '../utils/bodyLimit';
import { patchPostInCaches, removePostFromCaches } from '../utils/cacheHelpers';
import { formatPostAge, formatPostTimestamp, postPath } from '../utils/postFormat';

function postedLabel(createdAt: string): string {
  const age = formatPostAge(createdAt);
  if (age === 'now') {
    return 'posted just now';
  }
  // Older posts get a date ("19 Nov"), recent ones a duration ("2h").
  return /^\d+[mhd]$/.test(age) ? `posted ${age} ago` : `posted ${age}`;
}

export interface PostEditPageProps {
  renderAiAssistant?: (ai: ComposerAiController) => ReactNode;
  aiPollIntervalMs?: number;
}

function EditPostForm({
  post,
  renderAiAssistant,
  aiPollIntervalMs,
}: {
  post: PostResponse;
  renderAiAssistant?: (ai: ComposerAiController) => ReactNode;
  aiPollIntervalMs?: number;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const bodyId = useId();
  const original = post.body ?? '';
  const [body, setBody] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const ai = useComposerAi({
    body,
    setBody,
    completedMedia: post.media,
    sourcePostId: post.id,
    enabled: true,
    pollIntervalMs: aiPollIntervalMs,
  });

  const isDirty = body !== original || ai.appliedSuggestionId !== null;
  const guard = useLeaveGuard(isDirty && !saving && !deleting);
  const isEmpty = body.trim().length === 0 && post.media.length === 0;
  const bodyTooLong = isPostBodyTooLong(body);
  const canSave = isDirty && !isEmpty && !bodyTooLong && !saving;
  const counterId = `${bodyId}-counter`;
  const describedBy = [fieldError ? `${bodyId}-error` : null, counterId].filter(Boolean).join(' ');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave || savingRef.current) {
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setFieldError(null);
    try {
      const appliedSuggestionId = ai.appliedSuggestionId;
      // Only the text (and optional AI provenance) changes; media is fixed after publishing (FR-13).
      const updated = await updatePost(post.id, {
        body,
        ...(appliedSuggestionId ? { ai_suggestion_id: appliedSuggestionId } : {}),
      });
      if (appliedSuggestionId) {
        ai.clearAppliedSuggestion();
        void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
      }
      patchPostInCaches(queryClient, post.id, () => updated);
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(post.author.id) });
      guard.allowNextNavigation();
      navigate(postPath(post.id), { replace: true });
    } catch (caught) {
      savingRef.current = false;
      setSaving(false);
      if (caught instanceof ApiError) {
        setFieldError(caught.fieldErrors.body ?? null);
        if (caught.status === 409) {
          setError(
            caught.detail ||
              caught.fieldErrors.ai_suggestion_id ||
              'This AI suggestion has already been used to publish.',
          );
          return;
        }
        if (caught.status === 422 && caught.fieldErrors.ai_suggestion_id) {
          ai.clearAppliedSuggestion();
          setError(caught.fieldErrors.ai_suggestion_id);
          return;
        }
        if (caught.status === 0) {
          setError('We could not reach AI Connect. Your edits are kept; try again.');
          return;
        }
      }
      setError('Your changes were not saved. Your edits are kept; try again.');
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePost(post.id);
      removePostFromCaches(queryClient, post.id);
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(post.author.id) });
      guard.allowNextNavigation();
      navigate('/', { replace: true, state: { postDeleted: true } });
    } catch {
      setDeleting(false);
      setConfirmDelete(false);
      setDeleteError('The post was not deleted. Try again.');
    }
  };

  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="edit-title">
        <header className="aic-page-header">
          <h1 id="edit-title" className="aic-page-title">
            Edit post
          </h1>
          <span className="aic-account-chip">
            <Avatar
              name={post.author.display_name}
              src={post.author.avatar_url}
              size="sm"
              tone="accent"
              decorative
            />
            <span className="fw-semibold">u/{post.author.username}</span>
            <span className="text-body-secondary">· {postedLabel(post.created_at)}</span>
          </span>
        </header>

        <form
          className="aic-card aic-editor-card"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
        >
          <div className="aic-editor-modebar">
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M4 20h4L19 9l-4-4L4 16z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
            <strong>Editing text</strong>
            <span>
              {post.media.length > 0 ? 'Media stays as published' : 'Only the text can change'}
            </span>
          </div>

          <div className="aic-editor-body">
            {error ? <ErrorAlert message={error} onDismiss={() => setError(null)} /> : null}

            <div className="d-flex flex-column gap-1">
              <label htmlFor={bodyId} className="visually-hidden">
                Post text
              </label>
              <textarea
                id={bodyId}
                className={`form-control aic-editor-textarea ${fieldError || bodyTooLong ? 'is-invalid' : ''}`.trim()}
                rows={6}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                aria-invalid={fieldError || bodyTooLong ? true : undefined}
                aria-describedby={describedBy}
              />
              {fieldError ? (
                <div id={`${bodyId}-error`} className="invalid-feedback d-block">
                  {fieldError}
                </div>
              ) : null}
              <BodyCounter id={counterId} body={body} />
            </div>

            <LockedMediaStrip media={post.media} />

            <div className="aic-editor-footer">
              <span
                className={`aic-editor-status ${bodyTooLong ? 'is-error' : ''}`.trim()}
                role="status"
                aria-live="polite"
              >
                {isEmpty
                  ? 'A post without media needs some text.'
                  : bodyTooLong
                    ? postBodyLimitMessage(body)
                    : 'Saved posts show an “edited” label.'}
              </span>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn aic-btn-surface"
                  onClick={() => navigate(postPath(post.id))}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary px-4"
                  disabled={!canSave}
                  aria-busy={saving || undefined}
                >
                  {saving ? (
                    <LoadingSpinner size="sm" variant="inherit" label="Saving…" showLabel inline />
                  ) : (
                    'Save changes'
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      <aside className="aic-page-rail" aria-label="About this post">
        <section className="aic-card" aria-labelledby="this-post-title">
          <h2 id="this-post-title" className="aic-card-title">
            This post
          </h2>
          <dl className="aic-facts">
            <div>
              <dt>Posted</dt>
              <dd>{formatPostTimestamp(post.created_at)}</dd>
            </div>
            <div>
              <dt>Last edited</dt>
              <dd>{post.edited_at ? formatPostTimestamp(post.edited_at) : 'Never'}</dd>
            </div>
            {post.ai_assisted ? (
              <div>
                <dt>Label</dt>
                <dd className="text-primary fw-semibold">AI-assisted</dd>
              </div>
            ) : null}
          </dl>
        </section>

        {renderAiAssistant ? renderAiAssistant(ai) : <AiAssistantPanel ai={ai} />}

        {post.media.length > 0 ? (
          <section className="aic-card" aria-labelledby="swap-media-title">
            <h2 id="swap-media-title" className="aic-card-title mb-1">
              Need different media?
            </h2>
            <p className="aic-card-text mb-3">Delete this post and create a new one.</p>
            {deleteError ? <ErrorAlert className="mb-2" message={deleteError} /> : null}
            <button
              type="button"
              className="btn btn-sm aic-btn-danger-soft"
              onClick={() => setConfirmDelete(true)}
            >
              Delete post
            </button>
          </section>
        ) : null}
      </aside>

      <ConfirmModal
        isOpen={guard.isBlocked}
        title="Discard your changes?"
        description="Your edits to this post won't be saved."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onCancel={guard.stay}
        onConfirm={guard.proceed}
      />

      <ConfirmModal
        isOpen={confirmDelete}
        title="Delete this post?"
        description="The post and its media are removed for everyone. This can't be undone."
        confirmLabel="Delete post"
        isConfirming={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}

/** Edit an owned post (FR-13): reuses the composer card, text only. Route `/posts/:postId/edit`. */
export function PostEditPage({ renderAiAssistant, aiPollIntervalMs }: PostEditPageProps = {}) {
  const { postId } = useParams<{ postId: string }>();
  const { user } = useAuth();
  const query = usePost(postId);

  if (query.isPending) {
    return (
      <div className="py-5 d-flex justify-content-center">
        <LoadingSpinner size="md" label="Loading post…" showLabel />
      </div>
    );
  }

  if (query.isError) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="aic-page-narrow">
        {notFound ? (
          <div className="aic-card">
            <EmptyState
              title="This post isn't available"
              description="It may have been deleted by its author."
              action={
                <Link to="/" className="btn btn-primary btn-sm">
                  Back to feed
                </Link>
              }
            />
          </div>
        ) : (
          <ErrorAlert
            title="Could not load the post"
            message="Try again in a moment."
            onRetry={() => void query.refetch()}
            isRetrying={query.isRefetching}
          />
        )}
      </div>
    );
  }

  if (!user || user.id !== query.data.author.id) {
    return (
      <div className="aic-page-narrow">
        <div className="aic-card">
          <EmptyState
            title="You can only edit your own posts"
            action={
              <Link to={postPath(query.data.id)} className="btn btn-primary btn-sm">
                Back to post
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <EditPostForm
      key={query.data.id}
      post={query.data}
      renderAiAssistant={renderAiAssistant}
      aiPollIntervalMs={aiPollIntervalMs}
    />
  );
}
