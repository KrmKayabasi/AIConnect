import { PilotBadge } from '@/components/motion/Mascot';
import { flyBookmark } from '@/components/motion/journeys';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookmarkIcon } from '@/components/ui';
import {
  loadEntries,
  same,
  storageGet,
  storagePut,
  Studio,
  toggleEntry,
  type Entry,
} from './studio';
export function StudioProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const key = userId ? 'aic.saved.' + userId : '';
  const [owner, setOwner] = useState(key);
  const [saved, setSaved] = useState(() => (key ? loadEntries(storageGet(key)) : []));
  const [notice, setNotice] = useState<{
    entry: Entry;
    position: number;
    removed: boolean;
    persisted: boolean;
  } | null>(null);
  // Session restoration must not remount the shell (or drop text typed into search).
  if (owner !== key) {
    setOwner(key);
    setSaved(key ? loadEntries(storageGet(key)) : []);
    setNotice(null);
  }
  useEffect(() => {
    if (!key) return;
    function update(e: StorageEvent) {
      if (e.key === key || e.key === null) setSaved(loadEntries(e.newValue));
    }
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [key]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 4400);
    return () => clearTimeout(timeout);
  }, [notice]);
  function toggle(entry: Entry) {
    const entries = toggleEntry(saved, entry);
    const persisted = storagePut(key, JSON.stringify(entries));
    const position = saved.findIndex((item) => same(item, entry));
    setNotice({
      position,
      entry: saved[position] ?? entry,
      removed: entries.length < saved.length,
      persisted,
    });
    setSaved(entries);
  }
  function markRead(entry: Entry) {
    const entries = saved.map((e) => (same(e, entry) ? { ...e, read: !e.read } : e));
    storagePut(key, JSON.stringify(entries));
    setSaved(entries);
  }
  return (
    <Studio.Provider value={key ? { saved, toggle, markRead } : null}>
      {children}
      <span hidden className="pilot-source">
        <PilotBadge />
      </span>

      <div aria-live="polite" className="saved-toast">
        {notice && (
          <div key={notice.entry.id + notice.removed}>
            <BookmarkIcon filled={!notice.removed} />
            <span>
              {notice.removed ? 'Removed' : 'Saved'}
              {!notice.persisted ? ' in this tab only' : ''}
            </span>
            {notice.removed ? (
              <button
                type="button"
                onClick={() => {
                  if (!saved.some((e) => same(e, notice.entry))) {
                    const entries = [...saved];
                    entries.splice(notice.position, 0, notice.entry);
                    storagePut(key, JSON.stringify(entries));
                    setSaved(entries);
                    const previous = Array.from(
                      document.querySelectorAll<HTMLElement>('[data-bookmark]'),
                    ).find((el) => el.dataset.bookmark === notice.entry.kind + notice.entry.id);
                    if (previous) flyBookmark(previous);
                  }
                  setNotice(null);
                }}
              >
                Undo
              </button>
            ) : (
              <Link to="/saved" onClick={() => setNotice(null)}>
                View saved
              </Link>
            )}
          </div>
        )}
      </div>
    </Studio.Provider>
  );
}
