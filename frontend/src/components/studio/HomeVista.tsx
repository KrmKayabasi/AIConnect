import { HiddenPilot } from '../motion/Scout';
import { useState, useEffect, useRef } from 'react';
import { Landscape } from './Landscape';
import { scenes } from './studio';

export function HomeVista({ name }: { name?: string }) {
  const header = useRef<HTMLElement>(null);
  // The landscape stretches to fill the banner. Keep the sun and moon round at every width.
  useEffect(() => {
    const sky = header.current?.querySelector('svg');
    if (!sky || !window.ResizeObserver) return;
    const observer = new ResizeObserver(
      ([
        {
          contentRect: { width, height },
        },
      ]) => {
        if (width && height)
          sky.style.setProperty('--disc-aspect', String((1000 * height) / (320 * width)));
      },
    );
    observer.observe(sky);
    return () => observer.disconnect();
  }, []);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let interval: number | undefined;
    function sync() {
      window.clearInterval(interval);
      if (!motion?.matches && !document.hidden)
        interval = window.setInterval(() => setStep((s) => s + 1), 5000);
    }
    sync();
    document.addEventListener('visibilitychange', sync);
    motion?.addEventListener('change', sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
      motion?.removeEventListener('change', sync);
    };
  }, []);
  const [date] = useState(() => new Date());
  const hour = date.getHours();
  const greeting =
    hour < 5
      ? 'Up late'
      : hour < 12
        ? 'Good morning'
        : hour < 18
          ? 'Good afternoon'
          : 'Good evening';
  const first = name?.trim().split(/\s+/)[0];
  return (
    <header
      ref={header}
      className="home-vista"
      onPointerMove={({ currentTarget, clientX, clientY, pointerType }) => {
        if (
          pointerType !== 'mouse' ||
          window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
        )
          return;
        const rect = currentTarget.getBoundingClientRect();
        currentTarget.style.setProperty(
          '--pan-x',
          ((clientX - rect.left) / rect.width - 0.5) * 14 + 'px',
        );
        currentTarget.style.setProperty(
          '--pan-y',
          ((clientY - rect.top) / rect.height - 0.5) * 8 + 'px',
        );
      }}
      onPointerLeave={({ currentTarget }) => {
        currentTarget.style.removeProperty('--pan-x');
        currentTarget.style.removeProperty('--pan-y');
      }}
    >
      <Landscape
        scene={scenes[step % scenes.length]}
        previous={step ? scenes[(step - 1) % scenes.length] : undefined}
      />
      {step % 3 !== 0 && <HiddenPilot key={step} scene={scenes[step % scenes.length]} />}
      <div className="vista-date">
        <b>Home</b>{' '}
        {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
      </div>
      <h1 id="home-title">{first ? greeting + ', ' + first + (hour < 5 ? '?' : '.') : 'Home'}</h1>
    </header>
  );
}
