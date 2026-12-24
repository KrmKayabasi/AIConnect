import { createContext } from 'react';

export const scenes = [
  'summit',
  'balloons',
  'coast',
  'islands',
  'fuji',
  'wind',
  'bridge',
  'city',
  'polar',
  'orbit',
  'falls',
  'desert',
  'savanna',
] as const;
export type Scene = (typeof scenes)[number];
export function sceneFor(value: string) {
  let seed = 0;
  for (const ch of value) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  return scenes[seed % scenes.length];
}
export type Kind = 'article' | 'issue' | 'post';
export type Entry = { id: string; kind: Kind; read?: boolean };
export const Studio = createContext<{
  saved: Entry[];
  toggle: (entry: Entry) => void;
  markRead: (entry: Entry) => void;
} | null>(null);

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

export function readKey(user: string, id: string) {
  return 'aic.read.' + user + '.' + id;
}
export function readRatio(key: string) {
  return Math.max(0, Math.min(1, Number(storageGet(key)) || 0));
}
