import type { Element } from 'hast';

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const IMAGE_PROTOCOLS = new Set(['http:', 'https:']);

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function parseAllowedMarkdownUrl(
  candidate: string | null | undefined,
  allowedProtocols: ReadonlySet<string>,
): string {
  if (!candidate) {
    return '';
  }
  const trimmed = candidate.trim();
  if (!trimmed || hasControlChars(trimmed)) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (!allowedProtocols.has(parsed.protocol)) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

export function isAllowedLinkUrl(candidate: string | null | undefined): string {
  return parseAllowedMarkdownUrl(candidate, LINK_PROTOCOLS);
}

export function isAllowedImageUrl(candidate: string | null | undefined): string {
  return parseAllowedMarkdownUrl(candidate, IMAGE_PROTOCOLS);
}

/**
 * Validate URLs inside Markdown content per NFR-04:
 * - links allow `http:`, `https:`, `mailto:`
 * - images allow `http:`, `https:`
 * Relative URLs, protocol-relative URLs, control characters, and `javascript:`/`data:` are dropped.
 */
export function safeMarkdownUrl(url: string, key?: string, node?: Readonly<Element>): string {
  const protocols = node?.tagName === 'img' || key === 'src' ? IMAGE_PROTOCOLS : LINK_PROTOCOLS;
  return parseAllowedMarkdownUrl(url, protocols);
}
