// Provisional post and media limits shown by the composer (WBS-5.5).
// They mirror backend/app/core/config.py. Change them here only; the composer, its hints and
// the client-side checks all read this file.

const MIB = 1024 * 1024;

/** Maximum post body length in Unicode code points, mirroring `POST_MAX_LENGTH` in `backend/app/core/config.py`. */
export const POST_MAX_LENGTH = 2000;

/** Maximum comment body length in Unicode code points, mirroring `COMMENT_MAX_LENGTH` in `backend/app/core/config.py`. */
export const COMMENT_MAX_LENGTH = 2000;

export const POST_LIMITS = {
  /** Most files (images and video together) one post can carry, mirroring `POST_MAX_IMAGES`. */
  maxAttachments: 4,
  /** Videos per post. Images and one video can be mixed. */
  maxVideos: 1,
  imageMaxBytes: 10 * MIB,
  videoMaxBytes: 100 * MIB,
  imageTypes: ['image/jpeg', 'image/png', 'image/webp'],
  videoTypes: ['video/mp4'],
  /**
   * Post text limit in characters (Unicode code points), matching `POST_MAX_LENGTH`. The composer
   * and the edit form show a counter and block posting past it. `null` hides the counter; the
   * backend still rejects long text and its message is shown on the field.
   */
  bodyMaxLength: POST_MAX_LENGTH as number | null,
  /** Comment text limit in characters (Unicode code points), matching `COMMENT_MAX_LENGTH`. */
  commentMaxLength: COMMENT_MAX_LENGTH,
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
