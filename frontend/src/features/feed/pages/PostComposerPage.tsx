import { launchPost } from '@/components/motion/journeys';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, ImagePlusIcon, PendingLabel } from '@/components/ui';
import {
  ACCEPTED_IMAGE_INPUT,
  ACCEPTED_VIDEO_INPUT,
  formatBytes,
  POST_LIMITS,
} from '@/config/posts';
import { useAuth } from '@features/account';
import {
  AiAssistantPanel,
  AiSuggestionPane,
  aiKeys,
  useComposerAi,
  useSuggestionReview,
  type ComposerAiController,
} from '@features/ai-assistant';
import { ApiError } from '@shared/api/client';
import { useFileDrop } from '@shared/hooks/useFileDrop';
import { createPost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { BodyCounter } from '../components/BodyCounter';
import { MediaStrip } from '../components/MediaStrip';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { useMediaUploads } from '../hooks/useMediaUploads';
import type { MediaRejection } from '../utils/mediaRules';
import { isPostBodyTooLong, postBodyLimitMessage } from '../utils/bodyLimit';
import { prependPostToFeedCache } from '../utils/cacheHelpers';
import { takeHandedOffFiles } from '../utils/composerHandoff';
import { postPath } from '../utils/postFormat';

const ACCEPTED_MEDIA_INPUT = `${ACCEPTED_IMAGE_INPUT},${ACCEPTED_VIDEO_INPUT}`;

interface ComposerLocationState {
  /** Text carried over from the home feed's inline composer. */
  body?: string;
}

function publishErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return 'We could not reach AI Connect. Your text and media are kept; try again.';
    }
    if (error.status === 409) {
      return (
        error.detail ||
        error.fieldErrors.ai_suggestion_id ||
        'This AI suggestion has already been used to publish.'
      );
    }
    if (error.status === 422 && error.fieldErrors.ai_suggestion_id) {
      return error.fieldErrors.ai_suggestion_id;
    }
  }
  return 'Your post was not published. Your text and media are kept; try again.';
}

export interface PostComposerPageProps {
  community?: { id: string; name: string };
  renderAiAssistant?: (ai: ComposerAiController) => ReactNode;
  aiPollIntervalMs?: number;
}

/**
 * New post (FR-11). One frame holds the
 * text, every attachment (up to four files, images and at most one video mixed) and the actions,
 * with the AI tasks in the rail. When a suggestion arrives the frame splits: your text on the
 * left, still editable, and the AI's on the right.
 */
export function PostComposerPage({
  community,
  renderAiAssistant,
  aiPollIntervalMs,
}: PostComposerPageProps = {}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  // Opened directly (no in-app history): Cancel goes to the feed instead of leaving the site.
  const goBack = () =>
    community
      ? navigate('/communities/' + encodeURIComponent(community.id))
      : location.key === 'default'
        ? navigate('/')
        : navigate(-1);
  const bodyId = useId();
  const uploads = useMediaUploads();

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(
    () => (location.state as ComposerLocationState | null)?.body ?? '',
  );
  const [rejections, setRejections] = useState<MediaRejection[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const submittingRef = useRef(false);

  const completedMedia = useMemo(
    () =>
      uploads.items.flatMap((item) => (item.status === 'done' && item.media ? [item.media] : [])),
    [uploads.items],
  );
  const ai = useComposerAi({
    body,
    setBody,
    completedMedia,
    enabled: true,
    pollIntervalMs: aiPollIntervalMs,
  });

  const review = useSuggestionReview(ai.pendingSuggestions);
  const reviewing = review.active !== null && !renderAiAssistant && !ai.needsNotice;

  const hasContent =
    body.trim().length > 0 || uploads.items.length > 0 || ai.appliedSuggestionId !== null;
  const guard = useLeaveGuard(hasContent && !submitting);

  const bodyTooLong = isPostBodyTooLong(body);
  const canPublish =
    (body.trim().length > 0 || uploads.mediaIds.length > 0) &&
    !bodyTooLong &&
    uploads.uploadingCount === 0 &&
    uploads.failedCount === 0 &&
    !submitting;

  const statusMessage = submitting
    ? 'Publishing…'
    : uploads.uploadingCount > 0
      ? `Waiting for ${uploads.uploadingCount} upload${uploads.uploadingCount === 1 ? '' : 's'} to finish`
      : uploads.failedCount > 0
        ? 'Retry or remove the failed upload to post'
        : bodyTooLong
          ? postBodyLimitMessage(body)
          : !hasContent
            ? 'Write something or add media to post'
            : '';

  const handleFiles = (files: File[]) => {
    setRejections(uploads.addFiles(files));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canPublish || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setFieldErrors({});

    try {
      const appliedSuggestionId = ai.appliedSuggestionId;
      const trimmed = body.trim();
      const post = await createPost({
        ...(trimmed ? { body } : {}),
        media_ids: uploads.mediaIds,
        ...(community ? { community_id: community.id } : {}),
        ...(appliedSuggestionId ? { ai_suggestion_id: appliedSuggestionId } : {}),
      });
      if (appliedSuggestionId) {
        ai.clearAppliedSuggestion();
        void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
      }
      uploads.releaseAll();
      queryClient.setQueryData(feedKeys.post(post.id), post);
      launchPost(post.id);
      if (community) {
        void queryClient.invalidateQueries({
          queryKey: [
            'communities',
            user?.id,
            '/communities/' + encodeURIComponent(community.id) + '/posts',
          ],
        });
      } else {
        prependPostToFeedCache(queryClient, post);
      }
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(post.author.id) });
      guard.allowNextNavigation();
      navigate(community ? '/communities/' + encodeURIComponent(community.id) : postPath(post.id));
    } catch (error) {
      submittingRef.current = false;
      setSubmitting(false);
      setSubmitError(publishErrorMessage(error));
      if (error instanceof ApiError) {
        setFieldErrors(error.fieldErrors);
        if (error.status === 422 && error.fieldErrors.ai_suggestion_id) {
          ai.clearAppliedSuggestion();
        }
      }
    }
  };

  const canAddMedia = uploads.items.length < POST_LIMITS.maxAttachments && !submitting;

  const drop = useFileDrop({ onFiles: handleFiles, disabled: !canAddMedia, pastePage: true });

  // Pictures dropped or pasted on the inline composer. After the mount has settled: Strict Mode
  // mounts twice in development, and the first unmount cancels uploads already under way.
  const handleFilesRef = useRef(handleFiles);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const files = takeHandedOffFiles();
      if (files.length > 0) {
        handleFilesRef.current(files);
      }
    });
    return () => window.clearTimeout(timer);
  }, []);

  // What the open suggestion takes out, marked in the text itself while the text is still the
  // one it was written for.
  const removals = reviewing
    ? review.active?.diff?.filter((segment) => segment.op !== 'insert')
    : undefined;
  const showRemovals =
    removals !== undefined && removals.map((segment) => segment.text).join('') === body;

  const focusText = () => textRef.current?.focus();

  const bodyError = fieldErrors.body;
  const mediaError = fieldErrors.media_ids;
  const counterId = `${bodyId}-counter`;
  const describedBy = [bodyError ? `${bodyId}-error` : null, counterId].filter(Boolean).join(' ');

  return (
    <div className={`aic-page-grid aic-compose ${reviewing ? 'is-reviewing' : ''}`.trim()}>
      <section className="aic-page-main" aria-labelledby="composer-title">
        <header className="aic-compose-header">
          <h1 id="composer-title" className="aic-compose-title">
            New post
          </h1>
          <span className="aic-compose-target">Posting to {community?.name ?? 'your profile'}</span>
        </header>

        <form
          className={`aic-card aic-compose-card ${drop.dragging ? 'is-dragging' : ''}`.trim()}
          onSubmit={(event) => void handleSubmit(event)}
          {...drop.dropProps}
          noValidate
        >
          <div className="aic-compose-panes">
            <div className="aic-compose-writing">
              {submitError ? (
                <ErrorAlert message={submitError} onDismiss={() => setSubmitError(null)} />
              ) : null}

              {user ? (
                <div className="aic-compose-author">
                  <Avatar
                    name={user.displayName}
                    initials={user.initials}
                    src={user.avatarUrl}
                    tone="accent"
                    decorative
                  />
                  {reviewing ? (
                    <h2 className="aic-compose-name">Your text</h2>
                  ) : (
                    <>
                      <span className="aic-compose-name">{user.displayName}</span>
                      <span className="aic-compose-handle">@{user.username}</span>
                    </>
                  )}
                </div>
              ) : null}

              <div>
                <label htmlFor={bodyId} className="visually-hidden">
                  Post text
                </label>
                {/* The wrapper mirrors the text so the field grows line by line with it. */}
                <div
                  className={`aic-compose-text ${showRemovals ? 'has-removals' : ''}`.trim()}
                  data-value={body}
                >
                  {showRemovals ? (
                    <div className="aic-compose-removals" aria-hidden="true">
                      {removals.map((segment, index) =>
                        segment.op === 'delete' ? (
                          <del key={index}>{segment.text}</del>
                        ) : (
                          <span key={index}>{segment.text}</span>
                        ),
                      )}
                    </div>
                  ) : null}
                  <textarea
                    ref={textRef}
                    id={bodyId}
                    rows={1}
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    placeholder="What did you build, measure or break?"
                    aria-invalid={bodyError || bodyTooLong ? true : undefined}
                    aria-describedby={describedBy}
                  />
                </div>
                {bodyError ? (
                  <div id={`${bodyId}-error`} className="invalid-feedback d-block">
                    {bodyError}
                  </div>
                ) : null}
              </div>

              {rejections.length > 0 ? (
                <div className="aic-rule-alert" role="alert">
                  <div className="d-flex justify-content-between gap-2">
                    <strong>
                      {rejections.length === 1
                        ? '1 file was not added'
                        : `${rejections.length} files were not added`}
                    </strong>
                    <button
                      type="button"
                      className="btn-close btn-close-sm"
                      aria-label="Dismiss"
                      onClick={() => setRejections([])}
                    />
                  </div>
                  <ul>
                    {rejections.map((rejection) => (
                      <li key={`${rejection.fileName}-${rejection.reason}`}>
                        <strong>{rejection.fileName}</strong> · {rejection.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {mediaError ? (
                <div className="aic-rule-alert" role="alert">
                  {mediaError}
                </div>
              ) : null}

              <MediaStrip
                items={uploads.items}
                onCancel={uploads.cancel}
                onRetry={uploads.retry}
                onRemove={uploads.remove}
                onMove={submitting ? undefined : uploads.reorder}
              />
            </div>

            {reviewing ? (
              <AiSuggestionPane
                ai={ai}
                review={review}
                onDecided={focusText}
                onClosed={focusText}
              />
            ) : null}
          </div>

          <input
            ref={mediaInputRef}
            type="file"
            className="visually-hidden"
            tabIndex={-1}
            aria-label="Attach media"
            accept={uploads.hasVideo ? ACCEPTED_IMAGE_INPUT : ACCEPTED_MEDIA_INPUT}
            multiple
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length > 0) {
                handleFiles(files);
              }
            }}
          />

          <div className="aic-compose-bar">
            <button
              type="button"
              className="aic-composer-tool"
              onClick={() => mediaInputRef.current?.click()}
              disabled={!canAddMedia}
              aria-describedby={`${bodyId}-media-hint`}
            >
              <ImagePlusIcon size={20} />
              Media
              <span className="aic-composer-tool-count">
                {uploads.items.length} of {POST_LIMITS.maxAttachments}
              </span>
            </button>
            <span
              className={`aic-editor-status ${(uploads.failedCount > 0 || bodyTooLong) && !submitting ? 'is-error' : ''} ${hasContent ? '' : 'visually-hidden'}`.trim()}
              role="status"
              aria-live="polite"
            >
              {statusMessage}
            </span>
            <span className="visually-hidden" role="status">
              {reviewing ? 'A suggestion from AI is ready next to your text.' : ''}
            </span>
            <div className="aic-compose-actions">
              <BodyCounter id={counterId} body={body} />
              <button
                type="button"
                className="aic-compose-cancel"
                onClick={goBack}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!canPublish}
                aria-busy={submitting || undefined}
              >
                <PendingLabel pending={submitting} pendingLabel="Posting…">
                  Post
                </PendingLabel>
              </button>
            </div>
          </div>
        </form>
        <div className="aic-compose-hints">
          <p id={`${bodyId}-media-hint`}>
            Up to {POST_LIMITS.maxAttachments} files: images (JPEG, PNG or WebP,{' '}
            {formatBytes(POST_LIMITS.imageMaxBytes)} each) and one MP4 video (
            {formatBytes(POST_LIMITS.videoMaxBytes)}). You can also drop or paste them here.
          </p>
          <p>You can edit the text after posting, but not the media.</p>
        </div>
      </section>

      {reviewing ? null : (
        <aside className="aic-page-rail" aria-label="AI help">
          {renderAiAssistant ? renderAiAssistant(ai) : <AiAssistantPanel ai={ai} review={review} />}
        </aside>
      )}

      <ConfirmModal
        isOpen={guard.isBlocked}
        title="Discard this post?"
        description={
          uploads.uploadingCount > 0
            ? "Your text and media won't be saved. Uploads in progress will be cancelled."
            : "Your text and media won't be saved."
        }
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onCancel={guard.stay}
        onConfirm={() => {
          uploads.discardAll();
          guard.proceed();
        }}
      />
    </div>
  );
}
