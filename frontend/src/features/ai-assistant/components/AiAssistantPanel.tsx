import { PilotBadge } from '@/components/motion/Mascot';
import { useRef, useState } from 'react';
import { ErrorAlert, LoadingSpinner } from '@/components/ui';
import type { AIRequestKind, AIRequestResponse } from '@/types/ai';
import type { ComposerAiController } from '../hooks/useComposerAi';
import { AiNoticeCard } from './AiNoticeCard';
import { AiRequestForm } from './AiRequestForm';
import { AiRequestList } from './AiRequestList';
import { AiSuggestionCard } from './AiSuggestionCard';

export interface AiAssistantPanelProps {
  ai: ComposerAiController;
}

/**
 * Right-rail / stacked AI review panel inside the composer (Board 22, WBS-10.4b).
 *
 * Non-blocking (NFR-15): never blocks manual editing or publishing while AI requests run
 * or when AI services are unavailable. Draft text only changes after explicit Accept or
 * Confirm (FR-64–69, NFR-28).
 */
export function AiAssistantPanel({ ai }: AiAssistantPanelProps) {
  // Paper R11: with text in the post, Improve my text leads; AiRequestForm falls back to
  // Draft a post while the post is empty.
  const [selectedKind, setSelectedKind] = useState<AIRequestKind>('post_edit');
  const [retryHint, setRetryHint] = useState<string | null>(null);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);

  const hasFormFieldError = Boolean(
    ai.error &&
    (ai.error.fieldErrors.prompt ||
      ai.error.fieldErrors.media_ids ||
      ai.error.fieldErrors.model_id),
  );
  const showBannerError = Boolean(ai.error && (!hasFormFieldError || ai.needsNotice));

  const handleRetryRequest = async (request: AIRequestResponse) => {
    if (ai.hasRetryInputs(request.id)) {
      const created = await ai.retryRequest(request.id);
      if (created !== null) {
        setRetryHint(null);
      }
      return;
    }

    if (request.kind === 'media_inference' && ai.completedMedia.length > 0) {
      await ai.requestInference();
      return;
    }

    const canSelectEdit = request.kind === 'post_edit' && ai.body.trim().length > 0;
    const canSelectInference = request.kind === 'media_inference' && ai.completedMedia.length > 0;
    setSelectedKind(
      request.kind === 'post_draft' || canSelectEdit || canSelectInference
        ? request.kind
        : 'post_draft',
    );
    setRetryHint('Enter a prompt and press Send to retry this request.');
    promptInputRef.current?.focus();
  };

  return (
    <section className="aic-card aic-ai-panel" aria-labelledby="ai-suggestions-title">
      <div className="aic-ai-panel-head">
        <h2 id="ai-suggestions-title" className="aic-card-title aic-ai-panel-title mb-0">
          <PilotBadge anger={ai.error ? 1 : 0} />
          <span>AI assistant</span>
        </h2>
      </div>

      {showBannerError && ai.error ? (
        <ErrorAlert message={ai.error.message} onDismiss={ai.clearError} />
      ) : null}

      {ai.isLoadingNotice && !ai.notice && !ai.needsNotice ? (
        <div className="py-2">
          <LoadingSpinner size="sm" label="Loading AI assistant…" showLabel inline />
        </div>
      ) : ai.noticeQuery.isError && !ai.notice && !ai.needsNotice ? (
        <div className="aic-ai-unavailable" role="status">
          <span>AI is unavailable. Your draft is kept.</span>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={ai.noticeQuery.isFetching}
            onClick={() => {
              void ai.noticeQuery.refetch();
            }}
          >
            Retry
          </button>
        </div>
      ) : ai.needsNotice ? (
        <AiNoticeCard ai={ai} />
      ) : ai.notice ? (
        <>
          {ai.requests.length > 0 && (
            <div
              className="mini-press"
              data-state={
                (
                  ai.requests.find((r) => r.status === 'running' || r.status === 'pending') ??
                  ai.requests[0]
                ).status
              }
              aria-hidden="true"
            >
              <PilotBadge />
              <span className="press-hand" />
              <span className="press-unit">
                <i />
              </span>
              <b />
            </div>
          )}
          <AiRequestForm
            ai={ai}
            selectedKind={selectedKind}
            onSelectKind={setSelectedKind}
            promptInputRef={promptInputRef}
            retryHint={retryHint}
            onClearRetryHint={() => setRetryHint(null)}
          />

          {ai.appliedSuggestionId ? (
            <p className="aic-ai-applied-note mb-0" role="status">
              AI suggestion applied to your draft. Publish when ready.
            </p>
          ) : null}

          {ai.pendingSuggestions.length > 0 || ai.suggestionsQuery.hasNextPage ? (
            <section className="aic-ai-section" aria-labelledby="ai-pending-heading">
              <h3 id="ai-pending-heading" className="aic-ai-subhead">
                Suggestions
              </h3>
              {ai.pendingSuggestions.length > 0 ? (
                <div className="aic-ai-suggestion-list">
                  {ai.pendingSuggestions.map((suggestion) => (
                    <AiSuggestionCard key={suggestion.id} suggestion={suggestion} ai={ai} />
                  ))}
                </div>
              ) : null}
              {!ai.pendingSuggestions.length && ai.suggestionsQuery.hasNextPage ? (
                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm align-self-start"
                  disabled={ai.suggestionsQuery.isFetchingNextPage}
                  onClick={() => {
                    void ai.suggestionsQuery.fetchNextPage();
                  }}
                >
                  {ai.suggestionsQuery.isFetchingNextPage ? 'Loading…' : 'Load more suggestions'}
                </button>
              ) : null}
            </section>
          ) : null}

          <AiRequestList ai={ai} onRetry={(request) => void handleRetryRequest(request)} />

          <p className="aic-ai-hint aic-ai-footnote mb-0">
            Your draft only changes when you use a suggestion. Posts that use one get an
            “AI-assisted” label. Check numbers before you post.
          </p>
        </>
      ) : null}
    </section>
  );
}
