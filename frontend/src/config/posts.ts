// Provisional post and media limits shown by the composer (WBS-5.5).
// They mirror backend/app/core/config.py. Change them here only; the composer, its hints and
// the client-side checks all read this file.

const MIB = 1024 * 1024;

export const POST_LIMITS = {
  /** Most images one post can carry. */
  maxImages: 4,
  /** Videos per post. A post has images or one video, never both. */
  maxVideos: 1,
  imageMaxBytes: 10 * MIB,
  videoMaxBytes: 100 * MIB,
  imageTypes: ['image/jpeg', 'image/png', 'image/webp'],
  videoTypes: ['video/mp4'],
  /**
   * Character limit shown to the user. `null` means the composer shows no counter;
   * the backend still rejects very long text and its message is shown on the field.
   */
  bodyMaxLength: null as number | null,
} as const;

export const ACCEPTED_IMAGE_INPUT = POST_LIMITS.imageTypes.join(',');
export const ACCEPTED_VIDEO_INPUT = POST_LIMITS.videoTypes.join(',');

/** Human-readable size, e.g. 10 MB or 14.2 MB. */
export function formatBytes(bytes: number): string {
  if (bytes >= MIB) {
    const value = bytes / MIB;
    return `${Number.isInteger(value) ? value : value.toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}
