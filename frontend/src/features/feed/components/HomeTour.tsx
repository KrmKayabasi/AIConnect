import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mascot } from '@/components/motion/Mascot';
import { ChevronRightIcon, ChevronLeftIcon, CloseIcon } from '@/components/ui';

const steps = [
  {
    selector: '.home-vista',
    title: 'Welcome home!',
    text: 'I’m Pilot, your guide. Let me show you a few things you can do right here on Home.',
  },
  {
    selector: '.aic-inline-composer',
    title: 'Share a moment',
    text: 'Write a quick post here. Use Media for photos and videos, from a new build to a meme that made you laugh.',
  },
  {
    selector: '.aic-composer-tool-ai',
    title: 'Stuck on the first line?',
    text: 'Try Ask AI for a draft. You can edit it or start over. Nothing goes live until you press Post.',
  },
  {
    selector: '[data-tour-feed]',
    title: 'Your feed, your people',
    text: 'Your posts and updates from people you follow appear here, newest first. Like, reply or bookmark a post for later.',
  },
  {
    selector: '[aria-labelledby="who-to-follow-heading"],[data-testid="who-to-follow-loading"]',
    title: 'Find your people',
    text: 'Try Who to follow or search for a name. Follow people to see their posts right here on Home.',
  },
  {
    selector: '.aic-account-trigger',
    title: 'Over to you!',
    text: 'You can replay this tour from your avatar anytime. I’ll let you explore the rest of AI Connect on your own. Have fun!',
  },
];

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Fit the callout around the live target. On short screens scroll the page,
// keeping the spotlight below the sticky bar and clear of the callout.
function positionGuide(selector: string, spot: HTMLElement, card: HTMLElement) {
  const target =
    document.querySelector<HTMLElement>(selector) ??
    (selector === '[data-tour-feed]'
      ? document.querySelector<HTMLElement>('.aic-page-main .alert')
      : null) ??
    Array.from(
      document.querySelectorAll<HTMLElement>('.aic-topbar-search,.aic-topbar-search-icon'),
    ).find((node) => node.offsetWidth) ??
    document.querySelector<HTMLElement>('.aic-inline-composer');
  if (!target) return;
  const view = card.parentElement!;
  const w = view.clientWidth,
    h = view.clientHeight,
    cw = card.offsetWidth,
    ch = card.offsetHeight;
  const gap = 22,
    margin = 12;
  const topBar = target.closest('.aic-topbar');
  const safeTop = topBar
    ? 4
    : (document.querySelector('.aic-topbar')?.getBoundingClientRect().bottom ?? 60) + 9;
  const padding = topBar ? 8 : 6;
  let box = target.getBoundingClientRect();
  const beside = box.left >= cw + gap + margin + padding && box.height > ch && !topBar;
  const space = Math.max(38, h - safeTop - 2 * padding - margin - (beside ? 0 : ch + gap));
  let height = Math.min(box.height, space);
  // For a short viewport, stop at the last complete suggestion rather than cutting through an avatar.
  if (height < box.height) {
    const rows = Array.from(target.querySelectorAll('.aic-user-row')).map(
      (row) => row.getBoundingClientRect().bottom - box.top,
    );
    const last = rows.filter((y) => y <= space).pop();
    if (last) height = last;
  }
  const width = Math.min(w - 8, box.width + 2 * padding);
  const fitsBelow = box.top + height + padding + gap + ch <= h - margin;
  const fitsAbove = box.top - padding - gap - ch >= margin;
  if (
    !topBar &&
    (box.top - padding < safeTop ||
      box.top + height + padding > h - margin ||
      (!beside && !fitsBelow && !fitsAbove))
  ) {
    window.scrollBy({ top: box.top - safeTop - padding, behavior: 'instant' });
    box = target.getBoundingClientRect();
  }
  const x = clamp(box.left - padding, 4, w - width - 4);
  const y = clamp(box.top - padding, 4, h - height - 2 * padding - 4);
  const bottom = y + height + 2 * padding;
  const above = bottom + gap + ch > h - margin && y - gap - ch >= margin;
  const left = beside ? x - gap - cw : clamp(x + (width - cw) / 2, margin, w - cw - margin);
  const top = clamp(
    beside ? y + (height + 2 * padding - ch) / 2 : above ? y - gap - ch : bottom + gap,
    margin,
    h - ch - margin,
  );
  Object.assign(spot.style, {
    left: x + 'px',
    top: y + 'px',
    width: width + 'px',
    height: height + padding * 2 + 'px',
    borderRadius: width < 165 ? '99px' : '26px',
  });
  Object.assign(card.style, { left: left + 'px', top: top + 'px' });
  card.dataset.side = beside ? 'left' : above ? 'above' : 'below';
  card.style.setProperty('--tip', clamp(x + width / 2 - left, 27, cw - 27) + 'px');
}

export function HomeTour({ close }: { close: () => void }) {
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;
  const next = () => (last ? close() : setIndex(index + 1));
  const previous = () => setIndex(Math.max(0, index - 1));
  useLayoutEffect(() => {
    const node = dialog.current!;
    const originalY = window.scrollY;
    node.showModal();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => {
      node.close();
      window.scrollTo({ top: originalY, behavior: 'instant' });
    };
  }, []);
  useLayoutEffect(() => {
    const surface = card.current!,
      hole = spot.current!;
    const layout = () => positionGuide(step.selector, hole, surface);
    layout();
    // The feed and recommendation rail can replace their skeletons after we open.
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
    resize?.observe(surface);
    const main = document.getElementById('aic-main');
    const changes = new MutationObserver(layout);
    if (main) {
      resize?.observe(main);
      changes.observe(main, { childList: true, subtree: true });
    }
    const current = document.querySelector(step.selector);
    if (current) resize?.observe(current);
    window.addEventListener('resize', layout);
    window.addEventListener('scroll', layout);
    // Home has a short entrance transition, which does not trigger ResizeObserver.
    const settle = window.setTimeout(layout, 310);
    return () => {
      clearTimeout(settle);
      window.removeEventListener('resize', layout);
      window.removeEventListener('scroll', layout);
      resize?.disconnect();
      changes.disconnect();
    };
  }, [step]);
  return createPortal(
    <dialog
      ref={dialog}
      className="pilot-guide"
      aria-label="Home tour"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          if (!e.repeat) {
            if (e.key === 'ArrowLeft') previous();
            else if (!last) next();
          }
        }
      }}
    >
      <div ref={spot} className="tour-light" aria-hidden="true" />
      <div ref={card} className="tour-sheet">
        <div className="tour-interior">
          <div className="tour-top">
            <div className="tour-guide" inert aria-hidden="true">
              <Mascot hidden={false} failures={0} wave={index === 0 || last} />
            </div>
            <div className="tour-count">
              <span>HOME TOUR</span>{' '}
              <b>
                {index + 1} / {steps.length}
              </b>
              <div className="tour-track" aria-hidden="true">
                {steps.map((s, i) => (
                  <i key={s.selector} data-filled={i <= index} />
                ))}
              </div>
            </div>
            <button className="tour-close" type="button" onClick={close} aria-label="Close tour">
              <CloseIcon size={19} />
            </button>
          </div>
          <div aria-live="polite" aria-atomic="true" className="tour-announcement">
            <div key={index}>
              <span className="visually-hidden">
                Step {index + 1} of {steps.length}.{' '}
              </span>
              <h2>{step.title}</h2>
              <p>{step.text}</p>
            </div>
          </div>
          <div className="tour-nav">
            {!last && (
              <button type="button" className="tour-skip" onClick={close}>
                Skip tour
              </button>
            )}
            <button type="button" className="tour-back" disabled={!index} onClick={previous}>
              <ChevronLeftIcon size={16} />
              Back
            </button>
            <button type="button" className="tour-next" onClick={next}>
              {last ? 'Finish' : 'Next'}
              <ChevronRightIcon size={16} />
            </button>
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
