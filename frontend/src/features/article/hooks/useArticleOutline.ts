import { useEffect, useState, type RefObject } from 'react';
import { headingSlug } from '../utils/articleFormat';

export interface OutlineItem {
  id: string;
  text: string;
  level: 2 | 3;
}

/**
 * The h2 and h3 headings of the rendered article in `rootRef`, given ids so "On this page" can
 * link to them, and the one being read: the last heading above the upper third of the screen.
 * Runs again when `content` changes.
 */
export function useArticleOutline(rootRef: RefObject<HTMLElement | null>, content: string) {
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const used = new Map<string, number>();
    const headings = Array.from(root.querySelectorAll<HTMLHeadingElement>('h2, h3'));
    const next = headings.map((heading) => {
      const base = headingSlug(heading.textContent ?? '');
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      const id = seen === 0 ? base : `${base}-${seen + 1}`;
      heading.id = id;
      return { id, text: heading.textContent ?? '', level: heading.tagName === 'H3' ? 3 : 2 };
    }) as OutlineItem[];
    setItems(next);
    setActiveId(next[0]?.id ?? null);

    if (next.length === 0 || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.add(entry.target.id);
          } else {
            visible.delete(entry.target.id);
          }
        }
        const first = next.find((item) => visible.has(item.id));
        if (first) {
          setActiveId(first.id);
        }
      },
      { rootMargin: '0px 0px -66% 0px' },
    );
    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [rootRef, content]);

  return { items, activeId };
}
