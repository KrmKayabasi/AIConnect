import type { ReactNode } from 'react';
import { formatBytes, POST_LIMITS } from '@/config/posts';
import { SparkleIcon } from '@/components/ui';

/** Numbered posting rules card (right rail), generated from the provisional limits config. */
export function PostingRulesCard() {
  const rules = [
    'Images or a video, not both',
    `Up to ${POST_LIMITS.maxImages} images · JPEG, PNG, WebP · ${formatBytes(POST_LIMITS.imageMaxBytes)} each`,
    `1 video · MP4 · ${formatBytes(POST_LIMITS.videoMaxBytes)}`,
    'Media is fixed once posted; text can be edited',
  ];
  return (
    <section className="aic-card aic-rules-card" aria-labelledby="posting-rules-title">
      <h2 id="posting-rules-title" className="aic-card-title">
        Posting to AI Connect
      </h2>
      <ol className="aic-rules-list">
        {rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
    </section>
  );
}

/** AI suggestions entry. Stays a disabled placeholder until WBS-10.4b mounts its panel. */
export function AiSuggestionsCard({ children }: { children?: ReactNode } = {}) {
  if (children) {
    return (
      <section className="aic-card" aria-labelledby="ai-suggestions-title">
        {children}
      </section>
    );
  }
  return (
    <section className="aic-card" aria-labelledby="ai-suggestions-title">
      <h2 id="ai-suggestions-title" className="aic-card-title mb-1">
        AI suggestions
      </h2>
      <p className="aic-card-text mb-3">Coming soon. Your draft is never sent without asking.</p>
      <button type="button" className="btn btn-ai btn-sm" disabled>
        <SparkleIcon size={13} />
        Suggest edits
      </button>
    </section>
  );
}
