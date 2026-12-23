import { createContext } from 'react';

export const worlds = { summit: 'Alpine lake', coast: 'Beacon bay', city: 'Night train' };
export type Scene = keyof typeof worlds;
export type Kind = 'article' | 'issue' | 'post';
export type Entry = { id: string; kind: Kind };
export type Panel = 'focus' | 'commands' | null;

export const Studio = createContext<{
  panel: Panel;
  scene: Scene;
  changeScene: (scene: Scene) => void;
  open: (panel: Panel) => void;
  saved: Entry[];
  toggle: (entry: Entry) => void;
} | null>(null);

export const sceneNames = Object.keys(worlds) as Scene[];

export function storageGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function storagePut(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadEntries(raw: string | null): Entry[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item) =>
        item &&
        ['article', 'post', 'issue'].includes(item.kind) &&
        typeof item.id === 'string' &&
        /^[\w-]+$/.test(item.id),
    );
  } catch {
    return [];
  }
}
export const same = (a: Entry, b: Entry) => a.kind === b.kind && a.id === b.id;
export function toggleEntry(entries: Entry[], target: Entry) {
  return entries.some((e) => same(e, target))
    ? entries.filter((e) => !same(e, target))
    : [target, ...entries];
}
