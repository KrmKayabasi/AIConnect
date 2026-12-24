import { launchPost } from '@/components/motion/journeys';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigationType, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, ImagePlusIcon, LoadingSpinner } from '@/components/ui';
import {
  ACCEPTED_IMAGE_INPUT,
  ACCEPTED_VIDEO_INPUT,
  formatBytes,
  POST_LIMITS,
} from '@/config/posts';
import { useAuth } from '@features/account';
import {
  AiAssistantPanel,
  aiKeys,
  useComposerAi,
  type ComposerAiController,
} from '@features/ai-assistant';
import { ApiError } from '@shared/api/client';
import { createPost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { BodyCounter } from '../components/BodyCounter';
import { PostingRulesCard } from '../components/ComposerRail';
import { MediaStrip } from '../components/MediaStrip';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { useMediaUploads } from '../hooks/useMediaUploads';
import type { MediaRejection } from '../utils/mediaRules';
import { isPostBodyTooLong, postBodyLimitMessage } from '../utils/bodyLimit';
import { prependPostToFeedCache } from '../utils/cacheHelpers';
import { postPath } from '../utils/postFormat';

const ACCEPTED_MEDIA_INPUT = `${ACCEPTED_IMAGE_INPUT},${ACCEPTED_VIDEO_INPUT}`;

interface ComposerLocationState {
  /** Text carried over from the home feed's inline composer. */
  body?: string;
  quoteImage?: File;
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
 * Create post (wireframe 07, FR-11). One editor card: the text, then every attachment in one
 * strip (up to four files, images and at most one video mixed), then Media and Post. The AI
 * assistant sits in the rail.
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
  const [body, setBody] = useState(
    () => (location.state as ComposerLocationState | null)?.body ?? '',
  );
  const [rejections, setRejections] = useState<MediaRejection[]>([]);
  const navType = useNavigationType();
  const quoteImage = (location.state as ComposerLocationState | null)?.quoteImage;
  const addFiles = uploads.addFiles;
  useEffect(() => {
    // Only the initial hand-off should create an upload. A history revisit or refresh must not.
    if (navType !== 'PUSH' || community || !(quoteImage instanceof File)) return;
    const task = window.setTimeout(() => setRejections(addFiles([quoteImage])), 0);
    return () => window.clearTimeout(task);
  }, [navType, quoteImage, addFiles, community]);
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

  const slotsLeft = POST_LIMITS.maxAttachments - uploads.items.length;
  const canAddMedia = slotsLeft > 0 && !submitting;
  const addTile = canAddMedia
    ? {
        label: uploads.items.length === 0 ? 'Add images or a video' : 'Add media',
        accept: uploads.hasVideo ? ACCEPTED_IMAGE_INPUT : ACCEPTED_MEDIA_INPUT,
        multiple: true,
        onFiles: handleFiles,
      }
    : null;

  const bodyError = fieldErrors.body;
  const mediaError = fieldErrors.media_ids;
  const counterId = `${bodyId}-counter`;
  const describedBy = [bodyError ? `${bodyId}-error` : null, counterId].filter(Boolean).join(' ');

  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="composer-title">
        <header className="aic-page-header">
          <h1 id="composer-title" className="aic-page-title">
            Create post
          </h1>
          {user ? (
            <span className="aic-account-chip">
              <Avatar
                name={user.displayName}
                src={user.avatarUrl}
                size="sm"
                tone="accent"
                decorative
              />
              <span className="fw-semibold">@{user.username}</span>
              <span className="text-body-secondary">· {community?.name ?? 'your profile'}</span>
            </span>
          ) : null}
        </header>

        <form
          className="aic-card aic-editor-card"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
        >
          <div className="aic-editor-body">
            {submitError ? (
              <ErrorAlert message={submitError} onDismiss={() => setSubmitError(null)} />
            ) : null}

            <div className="d-flex flex-column gap-1">
              <label htmlFor={bodyId} className="visually-hidden">
                Post text
              </label>
              <textarea
                id={bodyId}
                className={`form-control aic-editor-textarea ${bodyError || bodyTooLong ? 'is-invalid' : ''}`.trim()}
                rows={5}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="What did you build, measure or break?"
                aria-invalid={bodyError || bodyTooLong ? true : undefined}
                aria-describedby={describedBy}
              />
              {bodyError ? (
                <div id={`${bodyId}-error`} className="invalid-feedback d-block">
                  {bodyError}
                </div>
              ) : null}
              <BodyCounter id={counterId} body={body} />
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

            {uploads.items.length > 0 ? (
              <MediaStrip
                items={uploads.items}
                onCancel={uploads.cancel}
                onRetry={uploads.retry}
                onRemove={uploads.remove}
                onMove={submitting ? undefined : uploads.reorder}
                addTile={addTile}
              />
            ) : null}

            <input
              ref={mediaInputRef}
              type="file"
              className="visually-hidden"
              tabIndex={-1}
              aria-label="Attach media"
              accept={addTile?.accept ?? ACCEPTED_MEDIA_INPUT}
              multiple
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length > 0) {
                  handleFiles(files);
                }
              }}
            />

            <div className="aic-editor-footer">
              <div className="aic-composer-tools">
                <button
                  type="button"
                  className="aic-composer-tool"
                  onClick={() => mediaInputRef.current?.click()}
                  disabled={!canAddMedia}
                  aria-describedby={`${bodyId}-media-hint`}
                >
                  <ImagePlusIcon size={18} />
                  Media
                  <span className="aic-composer-tool-count">
                    {uploads.items.length} of {POST_LIMITS.maxAttachments}
                  </span>
                </button>
              </div>
              <span
                className={`aic-editor-status ms-auto ${(uploads.failedCount > 0 || bodyTooLong) && !submitting ? 'is-error' : ''}`.trim()}
                role="status"
                aria-live="polite"
              >
                {statusMessage}
              </span>
              <div className="d-flex gap-2">
                <button
                  type="button"
                  className="btn aic-btn-surface"
                  onClick={goBack}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary px-4"
                  disabled={!canPublish}
                  aria-busy={submitting || undefined}
                >
                  {submitting ? (
                    <LoadingSpinner size="sm" variant="inherit" label="Posting…" showLabel inline />
                  ) : (
                    'Post'
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
        <p id={`${bodyId}-media-hint`} className="aic-editor-hint">
          Up to {POST_LIMITS.maxAttachments} files in one post: images (JPEG, PNG or WebP,{' '}
          {formatBytes(POST_LIMITS.imageMaxBytes)} each) and at most one MP4 video (
          {formatBytes(POST_LIMITS.videoMaxBytes)}). They show in the order you add them.
        </p>
      </section>

      <aside className="aic-page-rail" aria-label="Posting help">
        {renderAiAssistant ? renderAiAssistant(ai) : <AiAssistantPanel ai={ai} />}
        <PostingRulesCard />
      </aside>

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
