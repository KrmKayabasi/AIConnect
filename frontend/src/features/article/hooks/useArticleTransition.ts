import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { canMove } from '@/components/motion/journeys';

const list = [
  '.aic-article-row-title',
  '.aic-article-row-author',
  '.aic-article-row-cover',
  '.aic-article-row-tags',
];
const page = [
  '.aic-article-detail-title',
  '.aic-article-byline',
  '.aic-md-img',
  '.aic-article-detail-tags',
];
type Positions = (DOMRect | undefined)[];
// Only geometry crosses routes. A history key distinguishes Back from a fresh visit.
let flight: { id: string; key: string; y: number; from: Positions; back?: Positions } | undefined;

function measure(root: HTMLElement, selectors: string[]) {
  return selectors.map((selector) => root.querySelector(selector)?.getBoundingClientRect());
}
function land(root: HTMLElement, selectors: string[], source: Positions) {
  if (!canMove()) return;
  selectors.forEach((selector, i) => {
    const el = root.querySelector(selector),
      a = source[i];
    if (!el || !a?.width || a.bottom < 0 || a.top > innerHeight) return;
    const b = el.getBoundingClientRect();
    if (!b.width || b.bottom < 0 || b.top > innerHeight) return;
    const scale = Math.max(
      0.38,
      Math.min(1.65, i === 2 ? a.width / b.width : a.height / Math.max(1, b.height)),
    );
    el.animate(
      [
        {
          opacity: 0.4,
          transformOrigin: 'top left',
          transform: 'translate(' + (a.x - b.x) + 'px,' + (a.y - b.y) + 'px) scale(' + scale + ')',
        },
        { opacity: 1, transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: 470, delay: 30 * i, easing: 'cubic-bezier(.18,.78,.2,1)', fill: 'backwards' },
    );
  });
}

export function useArticleRow(id: string) {
  const { key } = useLocation();
  const row = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const origin = flight;
    if (!row.current || !origin?.back || origin.id !== id || origin.key !== key) return;
    window.scrollTo({ top: origin.y, behavior: 'instant' });
    land(row.current, list, origin.back);
    flight = undefined;
  }, [key, id]);
  function depart(e: MouseEvent) {
    if (
      !row.current ||
      e.defaultPrevented ||
      e.button ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    flight = { id, key, y: window.scrollY, from: measure(row.current, list) };
  }
  return { row, depart };
}
export function useArticleArrival(id?: string) {
  const sheet = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const article = sheet.current,
      origin = flight;
    if (!id || !article || !origin || origin.id !== id || origin.back) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    land(article, page, origin.from);
    return () => {
      origin.back = measure(article, page);
    };
  }, [id]);
  return sheet;
}
