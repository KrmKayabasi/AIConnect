import type { AIRequestCreate } from '@/types/ai';

const EDIT_SCOPES_STORAGE_KEY = 'aic.ai.edit_request_scopes.v1';
const REQUEST_INPUTS_STORAGE_KEY = 'aic.ai.request_inputs.v1';
const MAX_STORED_ENTRIES = 50;

const memoryBuckets = new Map<string, Record<string, unknown>>();

function readBucket<T>(storageKey: string): Record<string, T> {
  const fromMemory = (memoryBuckets.get(storageKey) as Record<string, T> | undefined) ?? {};
  if (typeof window === 'undefined') {
    return fromMemory;
  }
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) {
      return fromMemory;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fromMemory;
    }
    return parsed as Record<string, T>;
  } catch {
    return fromMemory;
  }
}

function writeBucketEntry<T>(storageKey: string, id: string, value: T): void {
  const existing = readBucket<T>(storageKey);
  const next: Record<string, T> = {};
  const entries = Object.entries(existing).filter(([key]) => key !== id);
  const trimmed =
    entries.length >= MAX_STORED_ENTRIES
      ? entries.slice(entries.length - MAX_STORED_ENTRIES + 1)
      : entries;
  for (const [key, entry] of trimmed) {
    next[key] = entry;
  }
  next[id] = value;

  memoryBuckets.set(storageKey, next);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage quota / restricted browsing errors; memory fallback remains active.
    }
  }
}

/** Build the composer scope key separating `/posts/new` drafts from specific `/posts/:id/edit` posts. */
export function buildComposerScopeKey(sourcePostId?: string): string {
  return sourcePostId ? `edit:${sourcePostId}` : 'new';
}

/** Persist the originating composer scope of a `post_edit` request for safe cross-route filtering. */
export function saveEditRequestScope(requestId: string, scopeKey: string): void {
  writeBucketEntry(EDIT_SCOPES_STORAGE_KEY, requestId, scopeKey);
}

/** Read recorded `post_edit` request scopes keyed by `request_id`. */
export function readEditRequestScopes(): Record<string, string> {
  return readBucket<string>(EDIT_SCOPES_STORAGE_KEY);
}

/** Persist the exact submitted inputs for a request so failed requests can be retried unchanged. */
export function saveRequestInput(requestId: string, payload: AIRequestCreate): void {
  writeBucketEntry(REQUEST_INPUTS_STORAGE_KEY, requestId, payload);
}

/** Retrieve saved `AIRequestCreate` inputs for retrying a failed request. */
export function getRequestInput(requestId: string): AIRequestCreate | null {
  const inputs = readBucket<AIRequestCreate>(REQUEST_INPUTS_STORAGE_KEY);
  return inputs[requestId] ?? null;
}

/** Clear cached AI composer session state (for deterministic Vitest isolation). */
export function clearComposerSessionStore(): void {
  memoryBuckets.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(EDIT_SCOPES_STORAGE_KEY);
      window.sessionStorage.removeItem(REQUEST_INPUTS_STORAGE_KEY);
    } catch {
      // Ignore unavailable storage during cleanup.
    }
  }
}
