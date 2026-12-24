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
function travel(node: HTMLElement, origin: Point, land: () => Element | null, ms: number) {
  const start = performance.now();
  function seek() {
    const target = land();
    const r = visible(target);
    if (!r || !target) {
      if (performance.now() - start < 1550 && !document.hidden) requestAnimationFrame(seek);
      return;
    }
    const from = origin,
      to = center(r);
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
        { transform: pose(from.x, from.y, 0, 1) },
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
      if (target.isConnected)
        target.animate(
          [
            { filter: 'brightness(1.18)', scale: '1.015' },
            { filter: 'brightness(1)', scale: '1' },
          ],
          { duration: 320 },
        );
    };
  }
  requestAnimationFrame(seek);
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
