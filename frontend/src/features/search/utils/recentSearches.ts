/** Recent top-bar searches, newest first, kept in this browser only. */
const STORAGE_KEY = 'aic.search.recent';
const LIMIT = 5;

export function readRecentSearches(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored)
      ? stored.filter((item): item is string => typeof item === 'string').slice(0, LIMIT)
      : [];
  } catch {
    return [];
  }
}

/** Put `query` first (once) and return the new list. */
export function rememberSearch(query: string): string[] {
  const next = [query, ...readRecentSearches().filter((item) => item !== query)].slice(0, LIMIT);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full quota: recent searches are a convenience only.
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
