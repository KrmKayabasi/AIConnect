// Post text length rules shared by the composer and the edit form (WBS-5.5a).
import { POST_LIMITS } from '@/config/posts';

/** Share of the limit at which the counter starts warning. */
export const NEAR_LIMIT_RATIO = 0.9;

export const numberFormat = new Intl.NumberFormat('en-US');

/**
 * Characters in a post body as the backend counts them: Unicode code points (Python `len`), so
 * an emoji counts once instead of as two UTF-16 units.
 */
export function postBodyLength(body: string): number {
  return Array.from(body).length;
}

/** True when the body is over `POST_LIMITS.bodyMaxLength` (never, when the limit is `null`). */
export function isPostBodyTooLong(body: string): boolean {
  const max = POST_LIMITS.bodyMaxLength;
  return max !== null && postBodyLength(body) > max;
}

/** Status line text for an over-long body, or `null` while the body fits. */
export function postBodyLimitMessage(body: string): string | null {
  const max = POST_LIMITS.bodyMaxLength;
  if (max === null || !isPostBodyTooLong(body)) {
    return null;
  }
  const over = postBodyLength(body) - max;
  return `Shorten the text by ${numberFormat.format(over)} character${over === 1 ? '' : 's'} to post`;
}
