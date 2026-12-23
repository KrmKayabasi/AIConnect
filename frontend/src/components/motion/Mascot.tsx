import { useEffect, useRef, useState } from 'react';
import type { mountRobot } from './robot';

type Robot = ReturnType<typeof mountRobot>;

// The lightweight badge doubles as a fallback on devices without WebGL2.
export function PilotBadge({ hidden = false, anger = 0 }: { hidden?: boolean; anger?: number }) {
  return (
    <span className="pilot" data-anger={Math.min(3, anger)} data-hidden={hidden} aria-hidden="true">
      <span className="pilot-antenna" />
      <span className="pilot-shell">
        <span className="pilot-glass">
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}

export function Mascot({ hidden, failures }: { hidden: boolean; failures: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bot = useRef<Robot | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    if (!element || !window.WebGL2RenderingContext) return;
    let disposed = false;
    const lost = () => setReady(false);
    element.addEventListener('webglcontextlost', lost);
    void import('./robot')
      .then(({ mountRobot }) => {
        if (disposed) return;
        const gl = element.getContext('webgl2', { alpha: true, antialias: true });
        if (!gl) return;
        bot.current = mountRobot(element, gl);
        setReady(true);
      })
      .catch(lost);
    return () => {
      disposed = true;
      element.removeEventListener('webglcontextlost', lost);
      bot.current?.dispose();
      bot.current = null;
    };
  }, []);
  useEffect(() => bot.current?.update(hidden, failures), [hidden, failures, ready]);
  return (
    <div
      className="orbit-stage"
      data-mood={hidden ? 'private' : Math.min(3, failures)}
      aria-hidden="true"
    >
      <div className="orbit-lines">
        <i />
        <i />
        <i />
      </div>
      <div className="orbit-stars">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="orbit-shadow" />
      {!hidden && failures > 1 && (
        <div className="orbit-steam" key={failures}>
          <i />
          <i />
          <i />
        </div>
      )}
      <canvas className="orbit-robot" ref={canvas} hidden={!ready} />
      {!ready && <PilotBadge hidden={hidden} anger={hidden ? 0 : failures} />}
    </div>
  );
}
