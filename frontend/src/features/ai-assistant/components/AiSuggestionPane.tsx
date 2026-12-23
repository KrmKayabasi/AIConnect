import { useEffect, useRef } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, ErrorAlert, SparkleIcon } from '@/components/ui';
import { TASK_TITLES, taskForRequest } from '../aiTasks';
import { getRequestInput } from '../hooks/composerSessionStore';
import type { ComposerAiController } from '../hooks/useComposerAi';
import type { SuggestionReview } from '../hooks/useSuggestionReview';
import { AiSuggestionCard } from './AiSuggestionCard';

export interface AiSuggestionPaneProps {
  ai: ComposerAiController;
  review: SuggestionReview;
  /** After a suggestion was used or discarded, so the page can move the focus. */
  onDecided?: () => void;
  /** After "Ask something else". */
  onClosed?: () => void;
}

/**
 * The open suggestion, side by side with the text. Its additions are marked here; what it takes
 * out is marked in the composer's own text (NFR-18: `<ins>` plus colour and weight).
 */
export function AiSuggestionPane({ ai, review, onDecided, onClosed }: AiSuggestionPaneProps) {
  const suggestion = review.active;
  const paneRef = useRef<HTMLDivElement>(null);

  // Asked for just now: the task list it was asked from is gone, so take the reader along.
  // Somebody who is typing keeps their place.
  const askedHere = suggestion !== null && ai.sessionRequestIds.includes(suggestion.request_id);
  useEffect(() => {
    if (askedHere && !document.activeElement?.matches('textarea, input')) {
      paneRef.current?.focus({ preventScroll: true });
      paneRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [askedHere]);

  if (!suggestion) {
    return null;
  }

  const input = getRequestInput(suggestion.request_id);
  const task = taskForRequest(suggestion.kind, input);
  const title =
    suggestion.kind === 'media_inference'
      ? 'From your charts'
      : suggestion.kind === 'post_draft'
        ? 'From your notes'
        : 'AI version';
  const kept = suggestion.diff?.filter((segment) => segment.op !== 'delete');
  const text =
    kept && kept.length > 0 ? (
      <p className="aic-ai-suggestion-text mb-0">
        {kept.map((segment, position) =>
          segment.op === 'insert' ? (
            <ins key={position}>{segment.text}</ins>
          ) : (
            <span key={position}>{segment.text}</span>
          ),
        )}
      </p>
    ) : undefined;

  return (
    <div ref={paneRef} className="aic-ai-pane" tabIndex={-1}>
      {ai.error ? <ErrorAlert message={ai.error.message} onDismiss={ai.clearError} /> : null}
      <AiSuggestionCard
        key={suggestion.id}
        suggestion={suggestion}
        ai={ai}
        text={text}
        onDecided={onDecided}
        heading={
          <div className="aic-ai-pane-head">
            <span className="aic-ai-pane-mark" aria-hidden="true">
              <SparkleIcon size={20} />
            </span>
            <h2 className="aic-ai-pane-title">{title}</h2>
            <p className="aic-ai-pane-source">
              {suggestion.kind === 'post_edit' && task !== 'custom' ? (
                <span>{TASK_TITLES[task]},</span>
              ) : null}{' '}
              <span>AI-generated</span>
            </p>
            {review.total > 1 ? (
              <div className="aic-ai-pane-nav">
                <button
                  type="button"
                  aria-label="Previous suggestion"
                  disabled={review.index === 0}
                  onClick={() => review.step(-1)}
                >
                  <ChevronLeftIcon size={16} />
                </button>
                <span>
                  {review.index + 1} of {review.total}
                </span>
                <button
                  type="button"
                  aria-label="Next suggestion"
                  disabled={review.index === review.total - 1}
                  onClick={() => review.step(1)}
                >
                  <ChevronRightIcon size={16} />
                </button>
              </div>
            ) : null}
          </div>
        }
        extraAction={
          <button
            type="button"
            className="aic-ai-task-action ms-auto"
            onClick={() => {
              review.close();
              onClosed?.();
            }}
          >
            Ask something else
          </button>
        }
      />
    </div>
  );
}
