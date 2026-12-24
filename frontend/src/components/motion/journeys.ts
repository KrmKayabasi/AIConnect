export const canMove = () =>
  typeof Element.prototype.animate === 'function' &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
type Point = { x: number; y: number };
function center(box: DOMRect) {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}
function visible(el: Element | null) {
  const r = el?.getBoundingClientRect();
  return r && r.width && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0
    ? r
    : null;
}
function carrier(kind: string) {
  const node = document.createElement('div');
  node.className = 'aic-flight ' + kind;
  node.setAttribute('aria-hidden', 'true');
  return node;
}
function travel(
  node: HTMLElement,
  origin: Point,
  land: () => Element | null,
  ms: number,
  initial = 1,
  reverse = false,
) {
  const start = performance.now();
  function seek() {
    const target = land();
    const r = visible(target);
    if (!r || !target) {
      if (performance.now() - start < 1550 && !document.hidden) requestAnimationFrame(seek);
      return;
    }
    let from = origin,
      to = center(r);
    if (reverse) [from, to] = [to, from];
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const arc = Math.min(112, Math.max(25, (from.y + to.y) / 2 - 45));
    const pose = (x: number, y: number, angle: number, scale: number) =>
      'translate3d(' +
      x +
      'px,' +
      y +
      'px,0) translate(-50%,-50%) rotate(' +
      angle +
      'deg) scale(' +
      scale +
      ')';
    document.body.append(node);
    const flight = node.animate(
      [
        { transform: pose(from.x, from.y, 0, initial) },
        {
          offset: 0.24,
          transform: pose(
            from.x + dx * 0.15,
            from.y + dy * 0.15 - arc * 0.72,
            dx < 0 ? -16 : 16,
            1.08,
          ),
        },
        {
          offset: 0.58,
          transform: pose(from.x + dx * 0.64, from.y + dy * 0.64 - arc, dx < 0 ? -24 : 24, 0.84),
        },
        { offset: 0.9, transform: pose(to.x, to.y, -5, 0.47), opacity: 1 },
        { transform: pose(to.x, to.y, 0, 0.23), opacity: 0 },
      ],
      { duration: ms, easing: 'cubic-bezier(.22,.55,.35,1)' },
    );
    flight.oncancel = () => node.remove();
    flight.onfinish = () => {
      node.remove();
      if (!reverse && target.isConnected)
        target.animate(
          [
            { filter: 'brightness(1.18)', scale: ms === 700 ? '1.015' : '1.12' },
            { filter: 'brightness(1)', scale: '1' },
          ],
          { duration: 320 },
        );
    };
  }
  requestAnimationFrame(seek);
}
// Only the robot canvas is copied. Never retain a screenshot of the credentials.
export function takePilot() {
  if (!canMove()) return;
  const source = document.querySelector<HTMLCanvasElement>('.orbit-robot:not([hidden])');
  const rect = visible(source);
  if (!source || !rect) return;
  const snapshot = document.createElement('canvas');
  source.dispatchEvent(new CustomEvent('pilot-portrait', { detail: snapshot }));
  if (!snapshot.dataset.ready) return;
  const node = carrier('pilot-flight');
  node.append(snapshot);
  const size = Math.min(rect.width, rect.height);
  node.style.width = (104 * rect.width) / size + 'px';
  node.style.height = (104 * rect.height) / size + 'px';
  return () =>
    travel(
      node,
      center(rect),
      () => document.querySelector('.aic-composer-tool-ai .pilot'),
      1000,
      Math.min(4, size / 104),
    );
}
export function launchPost(id: string) {
  if (!canMove()) return;
  const source = visible(
    document.querySelector(
      '.aic-inline-composer [type=submit],form:has(.aic-composer-tools) [type=submit]',
    ),
  );
  if (!source) return;
  const node = carrier('post-flight');
  node.append(document.createElement('i'), document.createElement('i'));
  travel(
    node,
    center(source),
    () =>
      Array.from(document.querySelectorAll('.aic-post-card')).find(
        (x) =>
          x.getAttribute('data-path') === '/posts/' + id || x.classList.contains('aic-post-detail'),
      ) ?? null,
    700,
  );
}
export function flyBookmark(btn: HTMLElement, reverse = false) {
  if (!canMove()) return;
  const rect = visible(btn);
  if (!rect) return;
  const nav = document.querySelector('.aic-sidenav-link[href="/saved"]');
  const catcher = visible(nav) ? nav : document.querySelector('.saved-toast>div');
  if (!catcher) return;
  const target = catcher.querySelector('svg') ?? catcher;
  const pos = visible(target);
  if (!pos) return;
  const robot = document.querySelector('.pilot-source .pilot');
  if (robot && !reverse) {
    const hand = carrier('mark-catch');
    hand.append(robot.cloneNode(true));
    const { x, y } = center(pos);
    hand.style.left = Math.max(x, 34) + 'px';
    hand.style.top = y - 26 + 'px';
    document.body.append(hand);
    hand
      .animate(
        [
          { opacity: 0, transform: 'translate(-50%,20%) scale(.6)' },
          { offset: 0.36, opacity: 1, transform: 'translate(-50%,-60%)' },
          { offset: 0.68, opacity: 1, transform: 'translate(-50%,-48%) rotate(10deg)' },
          { opacity: 0, transform: 'translate(-50%,-20%) scale(.55)' },
        ],
        { duration: 1100 },
      )
      .finished.finally(() => hand.remove())
      .catch(() => {});
  }
  travel(carrier('mark-flight'), center(rect), () => target, 600, 1, reverse);
}
