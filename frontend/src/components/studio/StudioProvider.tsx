import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkIcon } from '@/components/ui';
import { getSavedItems, importLocalList, removeSavedItem, saveItem } from './savedApi';
import { same, Studio, type Entry } from './studio';

type Change = { entry: Entry; save: boolean };
type Notice = Change & { userId: string; failed?: boolean };

const mutationKey = ['saved-items'];

function apply(entries: Entry[], { entry, save }: Change): Entry[] {
  const others = entries.filter((item) => !same(item, entry));
  return save ? [entry, ...others] : others;
}

export function StudioProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const client = useQueryClient();
  const queryKey = ['saved-items', userId];
  const [notice, setNotice] = useState<Notice | null>(null);
  const list = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      await importLocalList(userId!);
      return getSavedItems(signal);
    },
    enabled: Boolean(userId),
    // Picks up what was saved in another tab or on another device.
    refetchOnWindowFocus: true,
  });
  const saved = list.data ?? [];

  const change = useMutation<unknown, Error, Change>({
    mutationKey,
    // One at a time, so a quick save and remove reach the server in order.
    scope: { id: 'saved-items' },
    mutationFn: ({ entry, save }) => (save ? saveItem(entry) : removeSavedItem(entry)),
    onMutate: async (next) => {
      setNotice({ ...next, userId: userId! });
      await client.cancelQueries({ queryKey });
      client.setQueryData<Entry[]>(queryKey, (entries = []) => apply(entries, next));
    },
    onError: (_error, next) => {
      client.setQueryData<Entry[]>(queryKey, (entries = []) =>
        apply(entries, { ...next, save: !next.save }),
      );
      setNotice({ ...next, userId: userId!, failed: true });
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey }) === 1) return client.invalidateQueries({ queryKey });
    },
  });

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 4400);
    return () => clearTimeout(timeout);
  }, [notice]);

  const shown = notice?.userId === userId ? notice : null;
  return (
    <Studio.Provider
      value={
        userId
          ? {
              saved,
              isPending: list.isPending,
              isError: list.isError && !list.data,
              reload: () => void list.refetch(),
              toggle: (entry) =>
                change.mutate({ entry, save: !saved.some((item) => same(item, entry)) }),
            }
          : null
      }
    >
      {children}

      <div aria-live="polite" className="saved-toast">
        {shown && (
          <div key={shown.entry.id + shown.save + shown.failed}>
            <BookmarkIcon filled={shown.save !== Boolean(shown.failed)} />
            <span>
              {shown.failed
                ? `Couldn’t ${shown.save ? 'save' : 'remove'} this ${shown.entry.kind}`
                : shown.save
                  ? 'Saved'
                  : 'Removed'}
            </span>
            {shown.failed ? (
              <button
                type="button"
                onClick={() => change.mutate({ entry: shown.entry, save: shown.save })}
              >
                Try again
              </button>
            ) : shown.save ? (
              <Link to="/saved" onClick={() => setNotice(null)}>
                View saved
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => change.mutate({ entry: shown.entry, save: true })}
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </Studio.Provider>
  );
}
