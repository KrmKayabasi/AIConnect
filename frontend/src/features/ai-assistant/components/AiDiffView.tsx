import { useState, useLayoutEffect, useRef } from 'react';
import { canMove } from '@/components/motion/journeys';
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

  const group = useRef<HTMLDivElement>(null);
  const before = useRef<Map<string, DOMRect> | null>(null);
  const words = () => Array.from(group.current?.querySelectorAll<HTMLElement>('[data-word]') ?? []);
  function switchTo(next: 'diff' | 'result') {
    if (next === view) return;
    if (canMove()) {
      const old = new Map<string, DOMRect>();
      for (const el of words()) {
        const rect = el.getBoundingClientRect();
        if (el.closest('del')) {
          const ghost = document.createElement('span');
          ghost.className = 'diff-fade';
          ghost.textContent = el.textContent;
          ghost.style.left = rect.left + 'px';
          ghost.style.top = rect.top + 'px';
          document.body.append(ghost);
          ghost
            .animate(
              [{ opacity: 0.85 }, { opacity: 0, transform: 'translateY(-7px) scale(.58)' }],
              220,
            )
            .finished.finally(() => ghost.remove())
            .catch(() => {});
        } else old.set(el.dataset.word!, rect);
      }
      before.current = old;
    }
    setView(next);
  }
  useLayoutEffect(() => {
    if (!before.current) return;
    const poses = before.current;
    before.current = null;
    const frames = words().map((el) => ({
      el,
      rect: el.getBoundingClientRect(),
      prev: poses.get(el.dataset.word!),
    }));
    for (const { el, rect, prev } of frames) {
      const offset = prev
        ? 'translate(' + (prev.left - rect.left) + 'px,' + (prev.top - rect.top) + 'px)'
        : 'translateY(5px)';
      el.animate(
        [
          {
            transform: offset,
            opacity: prev ? 1 : 0,
            backgroundColor: view === 'result' ? '#50dbad52' : 'transparent',
          },
          { transform: 'none', opacity: 1, backgroundColor: 'transparent' },
        ],
        { duration: 360, easing: 'cubic-bezier(.22,.65,.24,1)' },
      );
    }
  }, [view]);
  const counts = new Map<string, number>();
  function tokens(text: string, removed = false) {
    // Keep the original whitespace and distinguish repeated words.
    return text.split(/(\s+)/u).map((part, index) => {
      if (!part.trim()) return part;
      const count = counts.get(part) ?? 0;
      if (!removed) counts.set(part, count + 1);
      return (
        <span className="diff-token" key={index} data-word={removed ? '' : part + ':' + count}>
          {part}
        </span>
      );
    });
  }
  return (
    <div ref={group} className="aic-ai-diff-block">
      <div className="aic-ai-diff-toolbar">
        <span className="aic-ai-eyebrow">Word changes</span>
        <div className="aic-ai-view-toggle" role="group" aria-label="Suggestion view">
          <button
            type="button"
            className={`aic-ai-view-btn ${view === 'diff' ? 'is-active' : ''}`.trim()}
            aria-pressed={view === 'diff'}
            onClick={() => switchTo('diff')}
          >
            Diff
          </button>
          <button
            type="button"
            className={`aic-ai-view-btn ${view === 'result' ? 'is-active' : ''}`.trim()}
            aria-pressed={view === 'result'}
            onClick={() => switchTo('result')}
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
                  {tokens(segment.text)}
                </ins>
              );
            }
            if (segment.op === 'delete') {
              return (
                <del key={index} className="aic-ai-diff-del">
                  {tokens(segment.text, true)}
                </del>
              );
            }
            return <span key={index}>{tokens(segment.text)}</span>;
          })}
        </div>
      ) : (
        <p className="aic-ai-suggestion-text mb-0" data-testid="ai-result-view">
          {tokens(content)}
        </p>
      )}
    </div>
  );
}
