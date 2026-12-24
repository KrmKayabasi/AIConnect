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

export function Mascot({
  hidden,
  failures,
  greeting,
  workspace,
  mail,
  wave = false,
}: {
  hidden: boolean;
  failures: number;
  greeting?: string;
  workspace?: string;
  mail?: boolean;
  wave?: boolean;
}) {
  const desk = workspace !== undefined;
  const registration = greeting !== undefined;
  const canvas = useRef<HTMLCanvasElement>(null);
  const bot = useRef<Robot | null>(null);
  const [ready, setReady] = useState(false);
  const [cheering, setCheering] = useState(false);
  useEffect(() => {
    if (!cheering && !wave) return;
    bot.current?.salute(true);
    const timeout = window.setTimeout(() => setCheering(false), 1750);
    return () => {
      window.clearTimeout(timeout);
      bot.current?.salute(false);
    };
  }, [cheering, ready, wave]);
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
        bot.current = mountRobot(element, gl, registration, desk);
        setReady(true);
      })
      .catch(lost);
    return () => {
      disposed = true;
      element.removeEventListener('webglcontextlost', lost);
      bot.current?.dispose();
      bot.current = null;
    };
  }, [registration, desk]);
  useEffect(() => {
    bot.current?.work(workspace ?? 'idle');
  }, [workspace, ready]);
  useEffect(
    () => bot.current?.update(hidden, failures, greeting, mail),
    [hidden, failures, greeting, mail, ready],
  );
  return (
    <div
      className="orbit-stage"
      data-mood={hidden ? 'private' : Math.min(3, failures)}
      data-cheering={cheering}
      data-registration={registration}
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
      {registration && (
        <div className="welcome-trail" aria-hidden="true">
          {mail ? (
            <svg key="mail" className="mail-flight" viewBox="0 0 80 80">
              <path d="M3 32 75 6 52 72 32 46Z" fill="#f9fbff" />
              <path d="M32 46 75 6 39 54 28 64Z" fill="#a6d6ff" />
              <path d="M39 54 28 64 44 59Z" fill="#2d39b3" />
            </svg>
          ) : hidden ? (
            <svg key="lock" viewBox="0 0 80 80" className="privacy-lock">
              <path
                d="M22 40V27a18 18 0 0 1 36 0v13"
                fill="none"
                stroke="#ecf2ff"
                strokeWidth="9"
              />
              <rect x="10" y="30" width="60" height="46" rx="14" fill="#ffdc79" />
              <path d="M40 46v13" stroke="#513488" strokeWidth="8" strokeLinecap="round" />
            </svg>
          ) : (
            <>
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </>
          )}
          {!ready && !hidden && <strong>{greeting}</strong>}
        </div>
      )}
      {!hidden && failures > 1 && (
        <div className="orbit-steam" key={failures}>
          <i />
          <i />
          <i />
        </div>
      )}
      <canvas aria-hidden="true" className="orbit-robot" ref={canvas} hidden={!ready} />
      <button
        type="button"
        aria-label="Say hi to the mascot"
        title="Say hi!"
        className="orbit-hi"
        onClick={() => setCheering(true)}
      >
        {cheering && (
          <span aria-hidden="true" className="orbit-sparks">
            {Array.from({ length: 10 }, (_, i) => (
              <i key={i} style={{ rotate: i * 36 + 'deg' }} />
            ))}
          </span>
        )}
      </button>
      {!ready && <PilotBadge hidden={hidden} anger={hidden ? 0 : failures} />}
    </div>
  );
}
