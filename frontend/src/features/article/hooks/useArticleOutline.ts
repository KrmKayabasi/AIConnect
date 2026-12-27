import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { headingSlug } from '../utils/articleFormat';

export interface OutlineItem {
  id: string;
  text: string;
  level: 2 | 3;
}

/**
 * How far down the screen the reader is taken to be reading: a third of the way, until the last
 * screenful. From there the line sinks to the bottom edge as the page runs out, so headings near
 * the end get their turn even though they can never scroll up to it.
 */
export function readingLine(scrollY: number, viewport: number, pageHeight: number): number {
  const start = viewport / 3;
  const maxScroll = pageHeight - viewport;
  if (maxScroll <= 0) {
    return start;
  }
  const stretch = Math.min(viewport, maxScroll);
  const progress = 1 - Math.min(1, Math.max(0, (maxScroll - scrollY) / stretch));
  return start + progress * (viewport - start);
}

/**
 * The h2 and h3 headings of the rendered article in `rootRef`, given ids so "On this page" can
 * link to them, and the one being read: the last heading above the reading line. `goTo` scrolls
 * to a heading and keeps it current until the reader scrolls. Runs again when `content` changes.
 */
export function useArticleOutline(rootRef: RefObject<HTMLElement | null>, content: string) {
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const pinned = useRef(false);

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

    pinned.current = false;
    if (next.length === 0) {
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinned.current) {
        return;
      }
      const line = readingLine(
        window.scrollY,
        window.innerHeight,
        document.documentElement.scrollHeight,
      );
      const passed = headings.filter((heading) => heading.getBoundingClientRect().top <= line);
      setActiveId((passed[passed.length - 1] ?? headings[0]).id);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    // Only the reader's own scrolling lets go of a heading picked from the list.
    const release = () => {
      pinned.current = false;
    };
    const releaseEvents = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    releaseEvents.forEach((name) => window.addEventListener(name, release, { passive: true }));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      releaseEvents.forEach((name) => window.removeEventListener(name, release));
    };
  }, [rootRef, content]);

  const goTo = useCallback((id: string) => {
    const heading = document.getElementById(id);
    if (!heading) {
      return;
    }
    pinned.current = true;
    setActiveId(id);
    heading.scrollIntoView({ block: 'start' });
    // Near the end the page cannot bring the heading to the top, so point it out where it is.
    if (heading.getBoundingClientRect().top > window.innerHeight / 3) {
      heading.animate?.(
        [{ backgroundColor: 'var(--aic-accent-soft-strong)' }, { backgroundColor: 'transparent' }],
        { duration: 1400, easing: 'ease-out' },
      );
    }
  }, []);

  return { items, activeId, goTo };
}
