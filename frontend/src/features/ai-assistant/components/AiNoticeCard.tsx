import { LoadingSpinner } from '@/components/ui';
import type { ComposerAiController } from '../hooks/useComposerAi';

const DEFAULT_NOTICE_TEXT =
  'AI features send the prompt and selected content you choose to an external model provider. Nothing is published without your review and approval.';

export interface AiNoticeCardProps {
  ai: ComposerAiController;
}

/** First-use external AI processing disclosure requiring explicit acknowledgement (FR-69). */
export function AiNoticeCard({ ai }: AiNoticeCardProps) {
  const noticeText = ai.notice?.text || DEFAULT_NOTICE_TEXT;

  return (
    <div className="aic-ai-notice" data-testid="ai-notice-gate">
      <h3 className="aic-ai-subhead">Before your first AI request</h3>
      <p className="aic-ai-notice-text mb-0">{noticeText}</p>
      <div className="aic-ai-notice-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={ai.isAcknowledgingNotice}
          aria-busy={ai.isAcknowledgingNotice || undefined}
          onClick={() => {
            void ai.acknowledgeNotice();
          }}
        >
          {ai.isAcknowledgingNotice ? (
            <LoadingSpinner size="sm" variant="inherit" label="Saving…" showLabel inline />
          ) : (
            'Acknowledge'
          )}
        </button>
      </div>
    </div>
  );
}
