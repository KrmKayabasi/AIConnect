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
export type Entry = { id: string; kind: Kind };
/** The signed-in member's saved items, kept on the server; null when signed out. */
export const Studio = createContext<{
  saved: Entry[];
  isPending: boolean;
  isError: boolean;
  reload: () => void;
  toggle: (entry: Entry) => void;
} | null>(null);
export const same = (a: Entry, b: Entry) => a.kind === b.kind && a.id === b.id;
