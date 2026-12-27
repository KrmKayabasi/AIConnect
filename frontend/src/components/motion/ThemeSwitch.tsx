import { canMove } from './journeys';
import { useEffect, useState, useRef } from 'react';

const key = 'aic.theme';
const getDark = () => document.documentElement.dataset.bsTheme === 'dark';

export function ThemeSwitch() {
  const dragStart = useRef<number | null>(null);
  const [dark, setDark] = useState(getDark);
  useEffect(() => {
    const system = window.matchMedia?.('(prefers-color-scheme: dark)');
    function sync() {
      try {
        const preference = localStorage.getItem(key);
        const next = preference ? preference === 'dark' : !!system?.matches;
        document.documentElement.dataset.bsTheme = next ? 'dark' : 'light';
        setDark(next);
      } catch {
        // A blocked store leaves this tab in control.
      }
    }
    window.addEventListener('storage', sync);
    system?.addEventListener('change', sync);
    return () => {
      window.removeEventListener('storage', sync);
      system?.removeEventListener('change', sync);
    };
  }, []);
  function toggle(button: HTMLButtonElement) {
    const theme = dark ? 'light' : 'dark';
    const root = document.documentElement;
    function apply() {
      root.dataset.bsTheme = theme;
      setDark(theme === 'dark');
    }
    if (document.startViewTransition && canMove() && !root.hasAttribute('data-eclipse')) {
      const { x, y, width, height } = button.getBoundingClientRect();
      root.style.setProperty('--origin-x', x + width / 2 + 'px');
      root.style.setProperty('--origin-y', y + height / 2 + 'px');
      root.dataset.eclipse = theme;
      const move = document.startViewTransition(apply);
      move.finished
        .finally(() => {
          delete root.dataset.eclipse;
          root.style.removeProperty('--origin-x');
          root.style.removeProperty('--origin-y');
        })
        .catch(() => {});
    } else apply();
    try {
      localStorage.setItem(key, theme);
    } catch {
      /* Session-only preference. */
    }
  }
  return (
    <button
      className="sky-switch"
      type="button"
      role="switch"
      aria-label="Dark mode"
      aria-checked={dark}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onPointerDown={(event) => {
        dragStart.current = event.clientX;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerCancel={() => {
        dragStart.current = null;
      }}
      onClick={(event) => {
        const distance =
          event.detail && dragStart.current !== null ? event.clientX - dragStart.current : 0;
        dragStart.current = null;
        if (Math.abs(distance) < 6 || distance > 0 !== dark) toggle(event.currentTarget);
      }}
    >
      <span className="sky-track" aria-hidden="true">
        <span className="sky-stars">✦</span>
        <span className="sky-clouds" />
        <span className="sky-orb">
          <i />
        </span>
      </span>
    </button>
  );
}
