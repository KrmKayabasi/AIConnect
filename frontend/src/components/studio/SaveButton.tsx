import { flyBookmark } from '@/components/motion/journeys';
import { useContext } from 'react';
import { BookmarkIcon } from '@/components/ui';
import { Studio, same, type Entry } from './studio';

export function SaveButton(entry: Entry) {
  const studio = useContext(Studio);
  if (!studio) return null;
  const active = studio.saved.some((item) => same(item, entry));
  return (
    <button
      type="button"
      className="save-item"
      aria-label={'Save ' + entry.kind}
      aria-pressed={active}
      data-bookmark={entry.kind + entry.id}
      title={active ? 'Remove from saved' : 'Save for later'}
      onClick={(e) => {
        e.stopPropagation();
        const button = e.currentTarget;
        studio.toggle(entry);
        requestAnimationFrame(() => flyBookmark(button, active));
      }}
    >
      <BookmarkIcon size={19} filled={active} />
    </button>
  );
}
