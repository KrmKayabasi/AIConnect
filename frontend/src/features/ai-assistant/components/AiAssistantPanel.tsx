import { PilotBadge } from '@/components/motion/Mascot';
import { ErrorAlert, LoadingSpinner } from '@/components/ui';
import type { ComposerAiController } from '../hooks/useComposerAi';
import type { SuggestionReview } from '../hooks/useSuggestionReview';
import { AiNoticeCard } from './AiNoticeCard';
import { AiSuggestionCard } from './AiSuggestionCard';
import { AiTaskList } from './AiTaskList';

export interface AiAssistantPanelProps {
  ai: ComposerAiController;
  /**
   * The composer shows suggestions beside the text and passes its review state here. Without it
   * the panel lists the suggestions itself.
   */
  review?: SuggestionReview;
}

/**
 * "Ask AI" in the composer's rail (FR-57–69).
 *
 * Non-blocking (NFR-15): writing and publishing go on while requests run or when AI is
 * unavailable. The text only changes after an explicit choice (FR-64, NFR-28).
 */
export function AiAssistantPanel({ ai, review }: AiAssistantPanelProps) {
  const suggestions = review ? [] : ai.pendingSuggestions;

  return (
    <section
      className={`aic-card aic-ai-panel ${ai.hasActiveRequests ? 'is-working' : ''}`.trim()}
      aria-labelledby="ask-ai-title"
    >
      <h2 id="ask-ai-title" className="aic-card-title aic-ai-panel-title mb-0" tabIndex={-1}>
        <PilotBadge anger={ai.error ? 1 : 0} />
        Ask AI
      </h2>

      {ai.error ? <ErrorAlert message={ai.error.message} onDismiss={ai.clearError} /> : null}

      {ai.isLoadingNotice && !ai.notice && !ai.needsNotice ? (
        <div className="py-2">
          <LoadingSpinner size="sm" label="Loading AI…" showLabel inline />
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
          {suggestions.length > 0 ? (
            <div className="aic-ai-suggestion-list">
              {suggestions.map((suggestion) => (
                <AiSuggestionCard key={suggestion.id} suggestion={suggestion} ai={ai} />
              ))}
            </div>
          ) : null}

          <AiTaskList
            ai={ai}
            closedSuggestions={review ? ai.pendingSuggestions : undefined}
            onView={review?.show}
          />

          {ai.pendingSuggestions.length === 0 && ai.suggestionsQuery.hasNextPage ? (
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
        </>
      ) : null}
    </section>
  );
}
