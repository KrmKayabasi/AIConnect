import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mascot } from '@/components/motion/Mascot';
import { ChevronRightIcon, ChevronLeftIcon, CloseIcon } from '@/components/ui';

interface TourStep {
  selector: string;
  title: string;
  text: string;
  menu?: 'Main menu' | 'Admin menu';
}

const homeSteps: TourStep[] = [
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
    text: 'Following shows your posts, the people you follow and your communities. Latest shows what everyone is posting.',
  },
  {
    selector: '[aria-labelledby="suggested-for-you-heading"],[aria-label="Suggested for you"]',
    title: 'Suggested for you',
    text: 'Looking for a good read? I’ll point out articles and issues here. Choose See all to explore more picks.',
  },
  {
    selector: '[aria-labelledby="who-to-follow-heading"],[data-testid="who-to-follow-loading"]',
    title: 'Find your people',
    text: 'Try Who to follow or search for a name. Follow people to see their posts right here on Home.',
  },
];
function menuItem(path: string, title: string, text: string): TourStep {
  return {
    selector: `#aic-sidenav a[href="${path}"]`,
    title,
    text,
    menu: path.startsWith('/admin/') ? 'Admin menu' : 'Main menu',
  };
}

const menuSteps = [
  menuItem(
    '/',
    'Home',
    'This is your way back to the feed. Wherever you go, choose Home to catch up with people you follow.',
  ),
  menuItem(
    '/explore',
    'Explore',
    'Pick an interest to see related articles and issues. Save your favorites to shape future suggestions.',
  ),
  menuItem(
    '/articles',
    'Articles',
    'Find a guide by topic or tag. When you have a story to tell, write your own article here.',
  ),
  menuItem(
    '/issues',
    'Issues',
    'Stuck on a project? Ask a question, compare solutions and mark the one that worked for you.',
  ),
  menuItem(
    '/communities',
    'Communities',
    'Join a group that shares your interests and post in its feed. You can also request a new community.',
  ),
  menuItem(
    '/saved',
    'Saved',
    'Your bookmarks live here. Revisit posts and issues, or switch to the bookshelf to browse saved articles.',
  ),
  menuItem(
    '/profile',
    'Profile',
    'Make this space yours with a photo, a bio and a cover. You can also find your posts and articles here.',
  ),
  menuItem(
    '/posts/new',
    'Post',
    'Have something to share? Open the full composer from any page to add a photo, a video or a quick update.',
  ),
];
const adminSteps = [
  menuItem(
    '/admin/communities',
    'Review queue',
    'Review community requests here. Approve a request or explain why it needs changes.',
  ),
  menuItem(
    '/admin/taxonomy',
    'Taxonomy',
    'Manage the topics and tags people use to organize articles and find related discussions.',
  ),
];
const finishStep: TourStep = {
  selector: '.aic-account-trigger',
  title: 'Over to you!',
  text: 'You can replay this tour from your avatar anytime. I’ll let you explore the rest of AI Connect on your own. Have fun!',
};
const memberTour = [...homeSteps, ...menuSteps, finishStep];
const adminTour = [...homeSteps, ...menuSteps, ...adminSteps, finishStep];

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Fit the callout around the live target. On short screens scroll the page,
// keeping the spotlight below the sticky bar and clear of the callout.
// Returns the target, so the caller can follow its size.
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
  if (!target) return null;
  card.style.width = '';
  const view = card.parentElement!;
  const w = view.clientWidth,
    h = view.clientHeight;
  let cw = card.offsetWidth,
    ch = card.offsetHeight;
  const gap = 22,
    margin = 12;
  const topBar = target.closest('.aic-topbar');
  const safeTop = topBar
    ? 4
    : (document.querySelector('.aic-topbar')?.getBoundingClientRect().bottom ?? 60) + 9;
  const padding = topBar ? 8 : 6;
  let box = target.getBoundingClientRect();
  const menu = target.closest<HTMLElement>('#aic-sidenav');
  let onRight = Boolean(menu) && box.right + padding + gap + cw + margin <= w;
  if (menu) {
    // Only scroll the drawer. The feed should stay in place while we tour the links.
    const bounds = menu.getBoundingClientRect();
    const start = bounds.top + padding + 4;
    const end = Math.min(bounds.bottom, h) - padding - 4;
    const top = clamp(box.top, start, end - box.height);
    if (top !== box.top) {
      menu.scrollTop += box.top - top;
      box = target.getBoundingClientRect();
    }
  }
  const beside = box.left >= cw + gap + margin + padding && box.height > ch && !topBar;
  const room = h - safeTop - 2 * padding - margin;
  // A post too tall to share the height with the callout gets it on its right, a little narrower
  // when needed, so the spotlight can go around the whole post.
  if (!menu && !topBar && !beside && box.height > room - ch - gap) {
    const free = w - box.right - padding - gap - margin;
    if (free >= 300) {
      onRight = true;
      if (free < cw) {
        card.style.width = free + 'px';
        cw = card.offsetWidth;
        ch = card.offsetHeight;
      }
    }
  }
  const aside = beside || onRight;
  const space = Math.max(38, room - (aside ? 0 : ch + gap));
  let height = Math.min(box.height, space);
  let over = false;
  // For a short viewport, stop at the last complete suggestion rather than cutting through an avatar.
  if (height < box.height) {
    const rows = Array.from(target.querySelectorAll('.aic-user-row')).map(
      (row) => row.getBoundingClientRect().bottom - box.top,
    );
    const last = rows.filter((y) => y <= space).pop();
    if (last) height = last;
    else if (!aside && !menu && !topBar) {
      // No room next to it either (a phone): light the whole post, with the callout over its end.
      over = true;
      height = Math.min(box.height, room);
    }
  }
  const width = Math.min(w - 8, box.width + 2 * padding);
  const fitsBelow = box.top + height + padding + gap + ch <= h - margin;
  const fitsAbove = box.top - padding - gap - ch >= margin;
  if (
    !menu &&
    !topBar &&
    (box.top - padding < safeTop ||
      box.top + height + padding > h - margin ||
      (!aside && !fitsBelow && !fitsAbove))
  ) {
    window.scrollBy({ top: box.top - safeTop - padding, behavior: 'instant' });
    box = target.getBoundingClientRect();
  }
  const x = clamp(box.left - padding, 4, w - width - 4);
  const y = clamp(box.top - padding, 4, h - height - 2 * padding - 4);
  const bottom = y + height + 2 * padding;
  const above = bottom + gap + ch > h - margin && y - gap - ch >= margin;
  const left = onRight
    ? x + width + gap
    : beside
      ? x - gap - cw
      : clamp(x + (width - cw) / 2, margin, w - cw - margin);
  const top = clamp(
    aside ? y + (height + 2 * padding - ch) / 2 : over ? h : above ? y - gap - ch : bottom + gap,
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
  card.style.setProperty('--tip-y', clamp(y + (bottom - y) / 2 - top, 27, ch - 27) + 'px');
  card.dataset.side = onRight
    ? 'right'
    : beside
      ? 'left'
      : over
        ? 'over'
        : above
          ? 'above'
          : 'below';
  card.style.setProperty('--tip', clamp(x + width / 2 - left, 27, cw - 27) + 'px');
  return target;
}

export function HomeTour({ close, isAdmin = false }: { close: () => void; isAdmin?: boolean }) {
  const steps = isAdmin ? adminTour : memberTour;
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const last = index >= steps.length - 1;
  const step = last ? finishStep : steps[index];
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
  const inMenu = Boolean(step.menu);
  useLayoutEffect(() => {
    if (!inMenu) return;
    const nav = document.getElementById('aic-sidenav');
    if (!nav) return;
    const originalTop = nav.scrollTop;
    return () => {
      nav.scrollTop = originalTop;
    };
  }, [inMenu]);
  useLayoutEffect(() => {
    const surface = card.current!,
      hole = spot.current!;
    // The feed and recommendation rail can replace their skeletons after we open, and a post
    // grows when its picture arrives: follow the size of whatever is lit now.
    let lit: HTMLElement | null = null;
    const layout = () => {
      const target = positionGuide(step.selector, hole, surface);
      if (target === lit) return;
      if (lit) resize?.unobserve(lit);
      if (target) resize?.observe(target);
      lit = target;
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
    layout();
    resize?.observe(surface);
    const main = document.getElementById('aic-main');
    const changes = new MutationObserver(layout);
    if (main) {
      resize?.observe(main);
      changes.observe(main, { childList: true, subtree: true });
    }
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
      data-menu={step.menu}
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
              <span>{step.menu ?? 'Home tour'}</span>{' '}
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
