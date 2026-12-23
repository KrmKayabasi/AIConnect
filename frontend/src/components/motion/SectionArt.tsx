import type { PointerEvent } from 'react';
import { PilotBadge } from './Mascot';

type Model = 'pages' | 'people' | 'question' | 'compass' | 'lens' | 'pilot';

// Tilt just the artwork. Moving text or the interactive controls makes them harder to target.
function tilt(event: PointerEvent<HTMLSpanElement>) {
  if (
    event.pointerType !== 'mouse' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;
  const art = event.currentTarget;
  const { left, top, width, height } = art.getBoundingClientRect();
  const pitch = (0.5 - (event.clientY - top) / height) * 26;
  const yaw = ((event.clientX - left) / width - 0.5) * 32;
  art.style.transform = `perspective(360px) rotateX(${pitch}deg) rotateY(${yaw}deg) scale(1.06)`;
}

export function SectionArt({ model }: { model: Model }) {
  const home = model === 'pilot';
  return (
    <span
      className={home ? 'home-art' : `sculpture sculpture-${model}`}
      aria-hidden="true"
      onPointerMove={tilt}
      onPointerLeave={(e) => e.currentTarget.style.removeProperty('transform')}
    >
      <i />
      <i />
      {home ? <PilotBadge /> : <i />}
    </span>
  );
}
