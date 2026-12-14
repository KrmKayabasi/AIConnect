import { useState } from 'react';
import type { AIRequestKind, AIRequestResponse, AIRequestStatus } from '@/types/ai';
import type { ComposerAiController } from '../hooks/useComposerAi';

const KIND_LABELS: Record<AIRequestKind, string> = {
  post_draft: 'Draft',
  post_edit: 'Edit',
  media_inference: 'Media',
};

const STATUS_META: Record<AIRequestStatus, { label: string; toneClass: string }> = {
  pending: { label: 'Pending', toneClass: 'is-pending' },
  running: { label: 'In progress', toneClass: 'is-running' },
  completed: { label: 'Completed', toneClass: 'is-completed' },
  failed: { label: 'Failed', toneClass: 'is-failed' },
  cancelled: { label: 'Cancelled', toneClass: 'is-cancelled' },
};

export interface AiRequestListProps {
  ai: ComposerAiController;
  onRetry: (request: AIRequestResponse) => void;
}

/**
 * Newest-first list of AI requests with accessible text status pills, cancellation for
 * active requests, and safe failure messages with retry (FR-61–63, NFR-18).
 */
export function AiRequestList({ ai, onRetry }: AiRequestListProps) {
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  if (ai.requests.length === 0) {
    return null;
  }

  const handleCancel = async (requestId: string) => {
    setCancellingId(requestId);
    try {
      await ai.cancelRequest(requestId);
    } finally {
      setCancellingId((current) => (current === requestId ? null : current));
    }
  };

  return (
    <section className="aic-ai-section" aria-labelledby="ai-requests-heading">
      <h3 id="ai-requests-heading" className="aic-ai-subhead">
        Your requests
      </h3>
      <ul className="aic-ai-request-list">
        {ai.requests.map((request) => {
          const statusInfo = STATUS_META[request.status];
          const isActive = request.status === 'pending' || request.status === 'running';
          const isCancellingThis = cancellingId === request.id && ai.isCancellingRequest;

          return (
            <li
              key={request.id}
              className="aic-ai-request-item"
              data-testid={`ai-request-${request.id}`}
            >
              <div className="aic-ai-request-row">
                <div className="aic-ai-request-meta">
                  <span className="aic-ai-request-kind">{KIND_LABELS[request.kind]}</span>
                  <span className={`aic-ai-status ${statusInfo.toneClass}`}>
                    {isActive ? (
                      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                    ) : null}
                    <span>{statusInfo.label}</span>
                  </span>
                </div>

                {isActive ? (
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={isCancellingThis}
                    aria-busy={isCancellingThis || undefined}
                    onClick={() => void handleCancel(request.id)}
                  >
                    {isCancellingThis ? 'Cancelling…' : 'Cancel'}
                  </button>
                ) : request.status === 'failed' ? (
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={ai.isSubmittingRequest}
                    onClick={() => onRetry(request)}
                  >
                    Retry
                  </button>
                ) : null}
              </div>

              {request.status === 'failed' ? (
                <p className="aic-ai-request-error mb-0">
                  {request.error_detail || 'The AI request failed. You can retry or keep writing.'}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {ai.requestsQuery.hasNextPage ? (
        <button
          type="button"
          className="btn aic-btn-surface btn-sm align-self-start"
          disabled={ai.requestsQuery.isFetchingNextPage}
          onClick={() => {
            void ai.requestsQuery.fetchNextPage();
          }}
        >
          {ai.requestsQuery.isFetchingNextPage ? 'Loading…' : 'Load more requests'}
        </button>
      ) : null}
    </section>
  );
}
