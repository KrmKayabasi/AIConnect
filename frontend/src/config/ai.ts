/**
 * AI request and polling limits mirroring `backend/app/core/config.py`.
 * Change them here only; validation helpers, hooks, and tests read this file.
 */

const MIB = 1024 * 1024;

/** Maximum AI prompt length in Unicode code points (`AI_PROMPT_MAX_LENGTH`). */
export const AI_PROMPT_MAX_LENGTH = 2000;

/** Maximum images allowed in one media inference request (`AI_MAX_MEDIA_PER_REQUEST`). */
export const AI_MAX_MEDIA_PER_REQUEST = 4;

/** Maximum videos allowed in one media inference request (`AI_MAX_VIDEOS_PER_REQUEST`). */
export const AI_MAX_VIDEOS_PER_REQUEST = 1;

/** Maximum video size in bytes allowed for inline AI inference (`AI_VIDEO_MAX_BYTES`). */
export const AI_VIDEO_MAX_BYTES = 10 * MIB;

/** Default cursor page size for AI requests and suggestions lists. */
export const AI_PAGE_SIZE = 20;

/** Polling interval while at least one AI request is `pending` or `running`. */
export const AI_POLL_INTERVAL_MS = 2000;

export const AI_LIMITS = {
  promptMaxLength: AI_PROMPT_MAX_LENGTH,
  maxMediaPerRequest: AI_MAX_MEDIA_PER_REQUEST,
  maxVideosPerRequest: AI_MAX_VIDEOS_PER_REQUEST,
  videoMaxBytes: AI_VIDEO_MAX_BYTES,
  pageSize: AI_PAGE_SIZE,
  pollIntervalMs: AI_POLL_INTERVAL_MS,
} as const;
