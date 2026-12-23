import { useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookmarkIcon } from '@/components/ui';
import {
  loadEntries,
  sceneNames,
  same,
  storageGet,
  storagePut,
  Studio,
  toggleEntry,
  type Scene,
  type Entry,
  type Panel,
} from './studio';
import { Commands } from './Commands';
import { Focus } from './Focus';

export function StudioProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const key = userId ? 'aic.saved.' + userId : '';
  const [owner, setOwner] = useState(key);
  const [saved, setSaved] = useState(() => (key ? loadEntries(storageGet(key)) : []));
  const [scene, setScene] = useState<Scene>(
    () => sceneNames.find((n) => n === storageGet('aic.scene')) ?? 'summit',
  );
  const [panel, open] = useState<Panel>(null);
  const [notice, setNotice] = useState<{
    entry: Entry;
    removed: boolean;
    persisted: boolean;
  } | null>(null);
  // Session restoration must not remount the shell (or drop text typed into search).
  if (owner !== key) {
    setOwner(key);
    setSaved(key ? loadEntries(storageGet(key)) : []);
    setNotice(null);
    open(null);
  }
  useEffect(() => {
    if (!key) return;
    function update(e: StorageEvent) {
      if (e.key === key || e.key === null) setSaved(loadEntries(e.newValue));
    }
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !e.repeat) {
        if (document.querySelector('dialog[open]:not(.command-box):not(.focus-room),.modal.show'))
          return;
        e.preventDefault();
        open((p) => (p === 'commands' ? null : 'commands'));
      }
    }
    window.addEventListener('storage', update);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('storage', update);
      window.removeEventListener('keydown', shortcut);
    };
  }, [key]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 4400);
    return () => clearTimeout(timeout);
  }, [notice]);
  function toggle(entry: Entry) {
    const entries = toggleEntry(saved, entry);
    const persisted = storagePut(key, JSON.stringify(entries));
    setNotice({ entry, removed: entries.length < saved.length, persisted });
    setSaved(entries);
  }
  function changeScene(name: Scene) {
    setScene(name);
    storagePut('aic.scene', name);
  }
  return (
    <Studio.Provider value={key ? { saved, toggle, scene, changeScene, open, panel } : null}>
      {children}
      {panel === 'commands' && <Commands />}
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
                  if (!saved.some((e) => same(e, notice.entry))) toggle(notice.entry);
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

export function StudioControls() {
  const studio = useContext(Studio);
  return studio ? (
    <>
      <button
        type="button"
        className="quick-trigger"
        title="Quick actions"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={() => studio.open('commands')}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M9 9H6a3 3 0 1 1 3-3v12a3 3 0 1 1-3-3h12a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3Z" />
        </svg>
        <kbd>Ctrl K</kbd>
        <span className="visually-hidden">Quick actions</span>
      </button>
      <Focus visible={studio.panel === 'focus'} />
    </>
  ) : null;
}
