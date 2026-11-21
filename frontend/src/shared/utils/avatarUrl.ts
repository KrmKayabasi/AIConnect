const DATA_IMAGE_URL_PATTERN = /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9.+_-]+(?:=[^;,]+)?)*,/i;
const BLOB_URL_PATTERN = /^blob:(?:https?:\/\/[^/\s?#]+\/\S+|null\/\S+|nodedata:[0-9a-f-]+)$/i;

export interface SanitizeAvatarUrlOptions {
  /** Allow client-generated `blob:` and `data:image/...` URLs for local previews. */
  allowLocalPreview?: boolean;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validate and trim an avatar URL candidate.
 * By default (API mode), accepts only `http:`, `https:`, or safe single-slash relative `/` paths.
 * When `allowLocalPreview` is true, also accepts safe `blob:` and `data:image/...` preview URLs.
 */
export function sanitizeAvatarUrl(
  candidate: unknown,
  options?: SanitizeAvatarUrlOptions,
): string | null {
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  if (!trimmed || hasControlChar(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return null;
    }
    try {
      const resolved = new URL(trimmed, 'http://localhost');
      return resolved.origin === 'http://localhost' ? trimmed : null;
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    if (options?.allowLocalPreview) {
      if (parsed.protocol === 'blob:') {
        return BLOB_URL_PATTERN.test(trimmed) ? trimmed : null;
      }
      if (parsed.protocol === 'data:') {
        return DATA_IMAGE_URL_PATTERN.test(trimmed) ? trimmed : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}
