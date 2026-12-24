import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { readRatio, storagePut } from './studio';

type Block = { top: number; height: number; kind: string };
export function ReadMap({
  root,
  progressKey,
}: {
  root: RefObject<HTMLElement | null>;
  progressKey?: string;
}) {
  const [blocks, draw] = useState<Block[]>([]);
  const indicator = useRef<HTMLSpanElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const scroll = root.current,
      bar = slider.current;
    const doc = scroll?.querySelector('article');
    if (!scroll || !bar || !doc) return;
    let resume = progressKey ? readRatio(progressKey) : 0,
      timer: number;
    function update() {
      if (!scroll || !bar) return;
      const ratio = Math.min(
        1,
        Math.max(0, scroll.scrollTop / Math.max(1, scroll.scrollHeight - scroll.clientHeight)),
      );
      if (indicator.current)
        indicator.current.textContent =
          scroll.scrollHeight > scroll.clientHeight ? Math.round(ratio * 100) + '%' : '';
      bar.value = String(Math.round(1000 * ratio));
      bar.setAttribute('aria-valuetext', Math.round(100 * ratio) + '%');
      bar.parentElement!.style.setProperty(
        '--pos',
        (scroll.scrollTop / Math.max(1, scroll.scrollHeight)) * 100 + '%',
      );
      scroll.style.setProperty('--read', String(ratio));
      if (progressKey && scroll.scrollHeight > scroll.clientHeight) {
        clearTimeout(timer);
        timer = window.setTimeout(() => storagePut(progressKey, String(ratio)), 150);
      }
    }
    function layout() {
      if (!scroll || !bar || !doc) return;
      const start = scroll.getBoundingClientRect().top - scroll.scrollTop,
        h = Math.max(1, scroll.scrollHeight);
      const nodes = Array.from(doc.querySelectorAll('article > h1, .aic-markdown > *'));
      const stride = Math.max(1, Math.ceil(nodes.length / 180));
      draw(
        nodes
          .filter((_, i) => i % stride === 0)
          .map((el) => {
            const box = el.getBoundingClientRect();
            const kind = el.matches('h1,h2,h3,h4')
              ? 'head'
              : el.matches('.aic-md-pre-wrap,.experiment,.aic-md-table-wrap')
                ? 'code'
                : el.querySelector('img')
                  ? 'image'
                  : 'prose';
            return { top: (100 * (box.top - start)) / h, height: (100 * box.height) / h, kind };
          }),
      );
      bar.parentElement!.style.setProperty('--view', (scroll.clientHeight / h) * 100 + '%');
      if (resume) scroll.scrollTop = resume * (h - scroll.clientHeight);
      update();
    }
    const stopResume = () => {
      resume = 0;
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
    observer?.observe(doc);
    observer?.observe(scroll);
    scroll.addEventListener('scroll', update);
    const events = ['wheel', 'pointerdown', 'keydown', 'touchstart'];
    events.forEach((name) => scroll.addEventListener(name, stopResume));
    bar.addEventListener('input', stopResume);
    layout();
    return () => {
      observer?.disconnect();
      scroll.removeEventListener('scroll', update);
      events.forEach((name) => scroll.removeEventListener(name, stopResume));
      bar.removeEventListener('input', stopResume);
      clearTimeout(timer);
      if (progressKey && scroll.scrollHeight > scroll.clientHeight) {
        storagePut(
          progressKey,
          String(scroll.scrollTop / (scroll.scrollHeight - scroll.clientHeight)),
        );
      }
    };
  }, [root, progressKey]);
  return (
    <>
      <span className="reader-percent" ref={indicator} aria-hidden="true" />
      <div className="read-map">
        {blocks.map((b, i) => (
          <i
            aria-hidden="true"
            key={i}
            className={b.kind}
            style={{ top: b.top + '%', height: b.height + '%' }}
          />
        ))}
        <span aria-hidden="true" />
        <input
          ref={slider}
          type="range"
          min="0"
          max="1000"
          step="1"
          defaultValue="0"
          aria-label="Reading position"
          onInput={(e) => {
            const t = root.current;
            if (t)
              t.scrollTop =
                (Number(e.currentTarget.value) / 1000) * (t.scrollHeight - t.clientHeight);
          }}
        />
      </div>
    </>
  );
}
