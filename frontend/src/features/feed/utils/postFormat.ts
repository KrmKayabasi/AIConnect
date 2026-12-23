import type { PostAuthor } from '@/components/ui';
import type { PostResponse, UserSummary } from '@/types/feed';

export function profilePath(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

export function postPath(postId: string): string {
  return `/posts/${encodeURIComponent(postId)}`;
}

export function toPostAuthor(author: UserSummary): PostAuthor {
  return {
    name: author.display_name || author.username,
    handle: author.username,
    avatarSrc: author.avatar_url,
    avatarTone: 'accent',
  };
}

// A short, one-paragraph post without media is set larger on the home feed and post detail.
const LEAD_MAX_LENGTH = 140;

export function isLeadPost(post: Pick<PostResponse, 'body' | 'media'>): boolean {
  const body = post.body?.trim() ?? '';
  return post.media.length === 0 && body.length <= LEAD_MAX_LENGTH && !body.includes('\n');
}

/** Compact age for meta rows: now, 5m, 3h, 2d, then a short date. */
export function formatPostAge(isoDate: string, now: number = Date.now()): string {
  const time = new Date(isoDate).getTime();
  if (Number.isNaN(time)) {
    return '';
  }
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) {
    return 'now';
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  const days = Math.round(hours / 24);
  if (days < 7) {
    return `${days}d`;
  }
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(time);
}

/** Clock time for the feed card footer: 14:20 today, "22 Dec, 22:10" before that. */
export function formatPostClock(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(
    date,
  );
  if (date.toDateString() === now.toDateString()) {
    return time;
  }
  return formatPostDate(isoDate, now);
}

/** Day of a post in short lists: "22 Dec", with the year once it's past. */
export function formatPostDay(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }).format(date);
}

/** Date and clock time for the post detail footer: "22 Dec, 22:10", with the year once it's past. */
export function formatPostDate(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(
    date,
  );
  return `${formatPostDay(isoDate, now)}, ${time}`;
}

/** Full timestamp for the detail meta row and the "edited" tooltip, e.g. 14:32 · 19 Nov 2026. */
export function formatPostTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(
    date,
  );
  const day = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
  return `${time} · ${day}`;
}

export function editedTooltip(post: Pick<PostResponse, 'edited_at'>): string | undefined {
  return post.edited_at ? `Edited ${formatPostTimestamp(post.edited_at)}` : undefined;
}
