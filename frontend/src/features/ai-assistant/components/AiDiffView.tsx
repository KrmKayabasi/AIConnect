import { useState } from 'react';
import type { DiffSegment } from '@/types/ai';

export interface AiDiffViewProps {
  diff: readonly DiffSegment[];
  content: string;
}

/**
 * Word-level diff viewer for edit suggestions using `<ins>` and `<del>` elements (NFR-18)
 * with a toggle to inspect the resulting text directly. All text renders as plain React text nodes.
 */
export function AiDiffView({ diff, content }: AiDiffViewProps) {
  const [view, setView] = useState<'diff' | 'result'>('diff');

  return (
    <div className="aic-ai-diff-block">
      <div className="aic-ai-diff-toolbar">
        <span className="aic-ai-eyebrow">Word changes</span>
        <div className="aic-ai-view-toggle" role="group" aria-label="Suggestion view">
          <button
            type="button"
            className={`aic-ai-view-btn ${view === 'diff' ? 'is-active' : ''}`.trim()}
            aria-pressed={view === 'diff'}
            onClick={() => setView('diff')}
          >
            Diff
          </button>
          <button
            type="button"
            className={`aic-ai-view-btn ${view === 'result' ? 'is-active' : ''}`.trim()}
            aria-pressed={view === 'result'}
            onClick={() => setView('result')}
          >
            Result
          </button>
        </div>
      </div>

      {view === 'diff' ? (
        <div className="aic-ai-diff" data-testid="ai-diff-view">
          {diff.map((segment, index) => {
            if (segment.op === 'insert') {
              return (
                <ins key={index} className="aic-ai-diff-ins">
                  {segment.text}
                </ins>
              );
            }
            if (segment.op === 'delete') {
              return (
                <del key={index} className="aic-ai-diff-del">
                  {segment.text}
                </del>
              );
            }
            return <span key={index}>{segment.text}</span>;
          })}
        </div>
      ) : (
        <p className="aic-ai-suggestion-text mb-0" data-testid="ai-result-view">
          {content}
        </p>
      )}
    </div>
  );
}
