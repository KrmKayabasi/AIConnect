import { useCallback, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

/** Kept in this browser only. public/theme.js reads the same key before the first paint. */
const STORAGE_KEY = 'aic.theme';
const SWITCHING_CLASS = 'aic-theme-switching';

const listeners = new Set<() => void>();

// The attribute on <html> is the truth: the stylesheet reads it too.
function readTheme(): Theme {
  return document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme: Theme): void {
  if (theme === readTheme()) {
    return;
  }
  const root = document.documentElement;
  // Every surface changes in the same frame instead of fading at its own speed.
  root.classList.add(SWITCHING_CLASS);
  root.setAttribute('data-bs-theme', theme);
  window.setTimeout(() => root.classList.remove(SWITCHING_CLASS), 50);
  listeners.forEach((listener) => listener());
}

function handleStorage(event: StorageEvent): void {
  if (event.key === STORAGE_KEY) {
    applyTheme(event.newValue === 'dark' ? 'dark' : 'light');
  }
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('storage', handleStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

/** The color theme of the whole app and a way to flip it. Other open tabs follow. */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const theme = useSyncExternalStore(subscribe, readTheme);
  const toggleTheme = useCallback(() => {
    const next: Theme = readTheme() === 'dark' ? 'light' : 'dark';
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode: the choice just isn't remembered.
    }
    applyTheme(next);
  }, []);
  return { theme, toggleTheme };
}
