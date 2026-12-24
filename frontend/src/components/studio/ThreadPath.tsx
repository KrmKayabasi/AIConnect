import { createContext, useContext, useState, type ReactNode } from 'react';
import { LinkIcon } from '@/components/ui';

const ThreadContext = createContext<{
  selected: string | null;
  toggle: (id: string) => void;
} | null>(null);

export function ThreadPath({ children }: { children: ReactNode }) {
  const [selected, select] = useState<string | null>(null);
  return (
    <ThreadContext.Provider
      value={{ selected, toggle: (id) => select((current) => (current === id ? null : id)) }}
    >
      {children}
    </ThreadContext.Provider>
  );
}

export function ThreadLink({ id, author }: { id: string; author: string }) {
  const state = useContext(ThreadContext);
  if (!state) return null;
  const active = state.selected === id;
  return (
    <button
      className="aic-comment-action thread-link"
      type="button"
      title={active ? 'Hide reply path' : 'Show reply path'}
      aria-label={'Reply path for ' + author}
      aria-pressed={active}
      onClick={() => state.toggle(id)}
    >
      <LinkIcon size={16} aria-hidden="true" />
    </button>
  );
}
