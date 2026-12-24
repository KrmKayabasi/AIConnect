import { useState } from 'react';
import type { AISuggestionResponse } from '@/types/ai';

export interface SuggestionReview {
  /** The suggestion open beside the text, or null while the task list shows. */
  active: AISuggestionResponse | null;
  /** 0-based position of `active` among the open suggestions. */
  index: number;
  total: number;
  step: (offset: 1 | -1) => void;
  /** Open one suggestion again after `close`. */
  show: (suggestionId: string) => void;
  /** Back to the task list; the suggestions stay pending and can be opened again. */
  close: () => void;
}

/**
 * Which pending suggestion is open beside the composer text. New ones open on their own, and the
 * one being read stays put when another arrives (FR-67).
 */
export function useSuggestionReview(pending: readonly AISuggestionResponse[]): SuggestionReview {
  const [closedIds, setClosedIds] = useState<readonly string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const open = pending.filter((item) => !closedIds.includes(item.id));
  const active = open.find((item) => item.id === activeId) ?? open[0] ?? null;
  if (active && active.id !== activeId) {
    setActiveId(active.id);
  }
  const index = active ? open.indexOf(active) : 0;

  return {
    active,
    index,
    total: open.length,
    step: (offset) => {
      const next = open[index + offset];
      if (next) {
        setActiveId(next.id);
      }
    },
    show: (suggestionId) => {
      setClosedIds([]);
      setActiveId(suggestionId);
    },
    close: () => setClosedIds(pending.map((item) => item.id)),
  };
}
