import type { InfiniteData } from '@tanstack/react-query';
import type { CursorPage } from '@/types/api';

/** Deduplicate items by `id`, keeping the first occurrence in order. */
export function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

/** Flatten an infinite cursor query into a duplicate-free list. */
export function flattenPages<T extends { id: string }>(
  data: InfiniteData<CursorPage<T>> | undefined,
): T[] {
  return data ? dedupeById(data.pages.flatMap((page) => page.items)) : [];
}
