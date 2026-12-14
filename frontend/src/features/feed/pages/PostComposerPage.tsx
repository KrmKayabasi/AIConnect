import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, LoadingSpinner } from '@/components/ui';
import {
  ACCEPTED_IMAGE_INPUT,
  ACCEPTED_VIDEO_INPUT,
  formatBytes,
  POST_LIMITS,
} from '@/config/posts';
import { useAuth } from '@features/account';
import { aiKeys, useComposerAi, type ComposerAiController } from '@features/ai-assistant';
import { ApiError } from '@shared/api/client';
import { createPost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { BodyCounter } from '../components/BodyCounter';
import { AiSuggestionsCard, PostingRulesCard } from '../components/ComposerRail';
import { MediaStrip } from '../components/MediaStrip';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { useMediaUploads } from '../hooks/useMediaUploads';
import type { MediaRejection } from '../utils/mediaRules';
import { isPostBodyTooLong, postBodyLimitMessage } from '../utils/bodyLimit';
import { prependPostToFeedCache } from '../utils/cacheHelpers';
import { postPath } from '../utils/postFormat';

type ComposerTab = 'text' | 'images' | 'video';

function TabIcon({ tab }: { tab: ComposerTab }) {
  const common = {
    width: 17,
    height: 17,
    viewBox: '0 0 24 24',
    'aria-hidden': true,
    focusable: false,
  } as const;
  if (tab === 'text') {
    return (
      <svg {...common}>
        <path
          d="M5 6h14M5 12h14M5 18h9"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (tab === 'images') {
    return (
      <svg {...common}>
        <rect
          x="3"
          y="4"
          width="18"
          height="16"
          rx="3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <circle cx="9" cy="10" r="1.8" fill="currentColor" />
        <path
          d="M4 18l5-5 4 4 3-3 4 4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect
        x="3"
        y="5"
        width="13"
        height="14"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
      />
      <path
        d="M16 10l5-3v10l-5-3z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect
        x="5"
        y="10"
        width="14"
        height="10"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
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

/** Create post (wireframe 07, FR-11) — Reddit-style editor card with Text / Images / Video tabs. */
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

  const [tab, setTab] = useState<ComposerTab>('text');
  const [body, setBody] = useState('');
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
    enabled: Boolean(renderAiAssistant),
    pollIntervalMs: aiPollIntervalMs,
  });

  const hasContent =
    body.trim().length > 0 || uploads.items.length > 0 || ai.appliedSuggestionId !== null;
  const guard = useLeaveGuard(hasContent && !submitting);

  // Follow the media kind so the tab matches what the draft carries.
  useEffect(() => {
    if (uploads.hasVideo) {
      setTab('video');
    } else if (uploads.imageCount > 0) {
      setTab((current) => (current === 'video' ? 'images' : current));
    }
  }, [uploads.hasVideo, uploads.imageCount]);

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

  const imagesLocked = uploads.hasVideo;
  const videoLocked = uploads.imageCount > 0;
  const imageSlotsLeft = POST_LIMITS.maxImages - uploads.imageCount;

  const tabs: Array<{ id: ComposerTab; label: string; locked: boolean; count?: string }> = [
    { id: 'text', label: 'Text only', locked: false },
    {
      id: 'images',
      label: 'Images',
      locked: imagesLocked,
      count: `${uploads.imageCount}/${POST_LIMITS.maxImages}`,
    },
    { id: 'video', label: 'Video', locked: videoLocked },
  ];

  const addTile =
    tab === 'images' && !imagesLocked && imageSlotsLeft > 0
      ? { label: 'Add image', accept: ACCEPTED_IMAGE_INPUT, multiple: true, onFiles: handleFiles }
      : tab === 'video' && !videoLocked && !uploads.hasVideo
        ? {
            label: 'Add video',
            accept: ACCEPTED_VIDEO_INPUT,
            multiple: false,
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
              <span className="fw-semibold">u/{user.username}</span>
              <span className="text-body-secondary">· {community?.name ?? 'your profile'}</span>
            </span>
          ) : null}
        </header>

        <form
          className="aic-card aic-editor-card"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
        >
          <div className="aic-editor-tabs" role="tablist" aria-label="Post type">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-controls="composer-panel"
                disabled={item.locked}
                title={
                  item.locked
                    ? 'A post can have images or a video, not both. Remove the media to switch.'
                    : undefined
                }
                className={`aic-editor-tab ${tab === item.id ? 'is-active' : ''}`.trim()}
                onClick={() => setTab(item.id)}
              >
                <TabIcon tab={item.id} />
                {item.label}
                {item.count ? <span className="aic-editor-tab-count">{item.count}</span> : null}
                {item.locked ? <LockIcon /> : null}
              </button>
            ))}
          </div>

          <div id="composer-panel" role="tabpanel" className="aic-editor-body">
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

            <MediaStrip
              items={uploads.items}
              onCancel={uploads.cancel}
              onRetry={uploads.retry}
              onRemove={uploads.remove}
              addTile={addTile}
            />

            {tab !== 'text' ? (
              <p className="aic-editor-hint">
                Up to {POST_LIMITS.maxImages} images (JPEG, PNG, WebP ·{' '}
                {formatBytes(POST_LIMITS.imageMaxBytes)} each) or 1 MP4 video (
                {formatBytes(POST_LIMITS.videoMaxBytes)}). Not both.
              </p>
            ) : null}

            <div className="aic-editor-footer">
              <span
                className={`aic-editor-status ${(uploads.failedCount > 0 || bodyTooLong) && !submitting ? 'is-error' : ''}`.trim()}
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
      </section>

      <aside className="aic-page-rail" aria-label="Posting help">
        <PostingRulesCard />
        {renderAiAssistant ? renderAiAssistant(ai) : <AiSuggestionsCard />}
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
