import { ApiError, apiFetch } from '@shared/api/client';
import { buildQuery } from '@shared/api/query';
import type { CursorPage } from '@/types/api';
import type { Entry } from './studio';

const root = '/users/me/saved-items';
const itemPath = ({ kind, id }: Entry) => `${root}/${kind}/${encodeURIComponent(id)}`;

export function saveItem(entry: Entry): Promise<Entry> {
  return apiFetch<Entry>(itemPath(entry), { method: 'PUT' });
}

export function removeSavedItem(entry: Entry): Promise<void> {
  return apiFetch<void>(itemPath(entry), { method: 'DELETE' });
}

/** The whole list, newest first: every save button on a page needs to know its own state. */
export async function getSavedItems(signal?: AbortSignal): Promise<Entry[]> {
  const entries: Entry[] = [];
  let cursor: string | null = null;
  do {
    const page: CursorPage<Entry> = await apiFetch<CursorPage<Entry>>(
      root + buildQuery({ limit: 50, cursor }),
      { signal },
    );
    entries.push(...page.items.map(({ kind, id }) => ({ kind, id })));
    cursor = page.next_cursor;
  } while (cursor);
  return entries;
}

/**
 * Lists used to live in this browser only. Moves such a list to the account once, oldest first so
 * the order survives. The local copy goes only when the server has answered for every item.
 */
export async function importLocalList(userId: string): Promise<void> {
  const key = 'aic.saved.' + userId;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    const entries: unknown = JSON.parse(raw);
    for (const entry of Array.isArray(entries) ? (entries as Entry[]).reverse() : []) {
      await saveItem(entry).catch((error: unknown) => {
        // Deleted since, or never valid: nothing to move.
        if (!(error instanceof ApiError && [404, 422].includes(error.status))) throw error;
      });
    }
    localStorage.removeItem(key);
  } catch (error) {
    if (error instanceof SyntaxError) localStorage.removeItem(key);
    // Otherwise the list stays here and the next visit tries again.
  }
}
