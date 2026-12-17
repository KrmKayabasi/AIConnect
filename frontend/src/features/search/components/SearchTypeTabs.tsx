import { useRef, type KeyboardEvent } from 'react';
import type { SearchType } from '@/types/search';
import { SEARCH_TABS, searchTabId } from '../utils/searchState';

export interface SearchTypeTabsProps {
  value: SearchType | null;
  panelId: string;
  onChange: (type: SearchType | null) => void;
}

/**
 * Type tabs (board 20). They scroll sideways at phone width; arrow keys, Home and End move
 * between tabs and select them.
 */
export function SearchTypeTabs({ value, panelId, onChange }: SearchTypeTabsProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    SEARCH_TABS.findIndex((tab) => tab.type === value),
  );

  const select = (index: number) => {
    const tab = SEARCH_TABS[index];
    tabRefs.current[index]?.focus();
    if (tab.type !== value) {
      onChange(tab.type);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = SEARCH_TABS.length - 1;
    const keyTargets: Record<string, number> = {
      ArrowRight: activeIndex === last ? 0 : activeIndex + 1,
      ArrowLeft: activeIndex === 0 ? last : activeIndex - 1,
      Home: 0,
      End: last,
    };
    const target = keyTargets[event.key];
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    select(target);
  };

  return (
    <div className="aic-search-tabs" role="tablist" aria-label="Result type">
      {SEARCH_TABS.map((tab, index) => {
        const selected = index === activeIndex;
        return (
          <button
            key={tab.label}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            id={searchTabId(tab.type)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            className="aic-search-tab"
            onClick={() => select(index)}
            onKeyDown={handleKeyDown}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
