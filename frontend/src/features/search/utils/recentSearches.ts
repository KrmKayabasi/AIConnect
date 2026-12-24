import { useSyncExternalStore } from 'react';

/** Recent searches, newest first, kept in this browser only. */
const STORAGE_KEY = 'aic.search.recent';
const LIMIT = 5;
const NONE: string[] = [];

const listeners = new Set<() => void>();
let snapshot: { raw: string | null; list: string[] } = { raw: null, list: NONE };

export function readRecentSearches(): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Private mode: no recent searches.
  }
  // The same array until the stored text changes, as useSyncExternalStore needs.
  if (raw !== snapshot.raw) {
    let list = NONE;
    try {
      const stored: unknown = JSON.parse(raw ?? '[]');
      if (Array.isArray(stored)) {
        list = stored.filter((item): item is string => typeof item === 'string').slice(0, LIMIT);
      }
    } catch {
      // Not ours or damaged: start over.
    }
    snapshot = { raw, list };
  }
  return snapshot.list;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** The recent searches, kept in step between the top bar, the search page and other tabs. */
export function useRecentSearches(): string[] {
  return useSyncExternalStore(subscribe, readRecentSearches);
}

/** Put `query` first (once). */
export function rememberSearch(query: string): void {
  const next = [query, ...readRecentSearches().filter((item) => item !== query)].slice(0, LIMIT);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full quota: recent searches are a convenience only.
  }
  listeners.forEach((listener) => listener());
}

export function clearRecentSearches(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
  listeners.forEach((listener) => listener());
}
