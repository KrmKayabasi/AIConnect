import { describe, expect, it } from 'vitest';
import { sanitizeAvatarUrl } from './avatarUrl';

const SAFE_NETWORK_AND_RELATIVE_URLS = [
  ['https://cdn.example.com/avatar.webp', 'https://cdn.example.com/avatar.webp'],
  ['  https://cdn.example.com/a.webp  ', 'https://cdn.example.com/a.webp'],
  ['http://localhost:9000/aiconnect/avatar.webp', 'http://localhost:9000/aiconnect/avatar.webp'],
  ['/avatars/alperen.webp', '/avatars/alperen.webp'],
  [' /media/avatars/a.webp ', '/media/avatars/a.webp'],
] as const;

const LOCAL_PREVIEW_ONLY_URLS = [
  'blob:https://app.aiconnect.local/550e8400-e29b-41d4-a716-446655440000',
  'blob:http://localhost:3000/550e8400-e29b-41d4-a716-446655440000',
  'blob:null/550e8400-e29b-41d4-a716-446655440000',
  'blob:nodedata:12a72eff-2ff5-4c84-b815-e7e7ececfe0e',
  'data:image/png;base64,iVBORw0KGgo=',
  'data:image/webp;base64,UklGRh4AAABXRUJQ',
  "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E",
] as const;

const ALWAYS_UNSAFE_URLS: unknown[] = [
  null,
  undefined,
  123,
  {},
  '',
  '   ',
  'javascript:alert(1)',
  '  JAVASCRIPT:alert(1)',
  'java\nscript:alert(1)',
  'java\tscript:alert(1)',
  'https://cdn.example.com/avatar\x00.webp',
  'https://cdn.example.com/avatar\x7f.webp',
  'vbscript:msgbox(1)',
  'data:text/html,<script>alert(1)</script>',
  'data:image/png;base64',
  'blob:javascript:alert(1)',
  'blob:ftp://example.com/550e8400',
  'blob:https://',
  'blob:http://',
  'blob:null/',
  'blob:https://example.com',
  'blob:nodedata:not-a-uuid/../../bad',
  '//evil.example/avatar.png',
  '/\\evil.example/avatar.png',
  'file:///etc/passwd',
  'relative/path.png',
];

describe('sanitizeAvatarUrl', () => {
  describe('API mode (default / allowLocalPreview: false)', () => {
    it.each(SAFE_NETWORK_AND_RELATIVE_URLS)('accepts and trims safe URL %j', (input, expected) => {
      expect(sanitizeAvatarUrl(input)).toBe(expected);
      expect(sanitizeAvatarUrl(input, { allowLocalPreview: false })).toBe(expected);
    });

    it.each(LOCAL_PREVIEW_ONLY_URLS)('rejects local preview URL %j', (previewUrl) => {
      expect(sanitizeAvatarUrl(previewUrl)).toBeNull();
      expect(sanitizeAvatarUrl(previewUrl, { allowLocalPreview: false })).toBeNull();
    });

    it.each(ALWAYS_UNSAFE_URLS)('rejects unsafe candidate %j', (unsafeCandidate) => {
      expect(sanitizeAvatarUrl(unsafeCandidate)).toBeNull();
      expect(sanitizeAvatarUrl(unsafeCandidate, { allowLocalPreview: false })).toBeNull();
    });
  });

  describe('local preview mode (allowLocalPreview: true)', () => {
    it.each(SAFE_NETWORK_AND_RELATIVE_URLS)('accepts and trims safe URL %j', (input, expected) => {
      expect(sanitizeAvatarUrl(input, { allowLocalPreview: true })).toBe(expected);
    });

    it.each(LOCAL_PREVIEW_ONLY_URLS)('accepts safe local preview URL %j', (previewUrl) => {
      expect(sanitizeAvatarUrl(previewUrl, { allowLocalPreview: true })).toBe(previewUrl);
    });

    it.each(ALWAYS_UNSAFE_URLS)('rejects unsafe candidate %j', (unsafeCandidate) => {
      expect(sanitizeAvatarUrl(unsafeCandidate, { allowLocalPreview: true })).toBeNull();
    });
  });
});
