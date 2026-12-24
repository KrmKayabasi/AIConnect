export function profilePath(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

export function communityPath(id: string): string {
  return `/communities/${encodeURIComponent(id)}`;
}
