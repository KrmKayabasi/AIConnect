import { useContext } from 'react';
import { BookmarkIcon } from '@/components/ui';
import { Studio, same, type Entry } from './studio';

export interface SaveButtonProps extends Entry {
  /** `aic-action` in a post's action row, so it looks like its neighbours. */
  className?: string;
}

export function SaveButton({ className = 'save-item', ...entry }: SaveButtonProps) {
  const studio = useContext(Studio);
  if (!studio) return null;
  const active = studio.saved.some((item) => same(item, entry));
  return (
    <button
      type="button"
      className={`${className} ${active ? 'is-active' : ''}`.trim()}
      aria-label={'Save ' + entry.kind}
      aria-pressed={active}
      title={active ? 'Remove from saved' : 'Save for later'}
      onClick={(e) => {
        e.stopPropagation();
        studio.toggle(entry);
      }}
    >
      <BookmarkIcon size={19} filled={active} />
    </button>
  );
}
