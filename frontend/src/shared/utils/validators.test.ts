import { describe, expect, it } from 'vitest';
import {
  AVATAR_MAX_BYTES,
  BIO_MAX_LENGTH,
  normalizeProfilePath,
  validateAvatarFile,
  validateBio,
  validateDisplayName,
} from './validators';

describe('normalizeProfilePath', () => {
  it.each(['mira', '@mira', 'u/mira', '/u/mira', '/u/mira/', '  u/mira  '])(
    'turns %j into /u/mira',
    (input) => {
      expect(normalizeProfilePath(input)).toBe('/u/mira');
    },
  );

  it.each(['', '   ', 'u/', '/u/mira/posts', 'mira chen', 'https://example.com/u/mira'])(
    'rejects %j',
    (input) => {
      expect(normalizeProfilePath(input)).toBeNull();
    },
  );
});

describe('profile & avatar validators', () => {
  it('enforces the 1–50 character display name rule after trimming (code-point count)', () => {
    expect(validateDisplayName('   ')).toBe('Display name is required.');
    expect(validateDisplayName('A'.repeat(50))).toBeNull();
    expect(validateDisplayName('🚀'.repeat(50))).toBeNull();
    expect(validateDisplayName('A'.repeat(51))).toBe('Display name must be at most 50 characters.');
    expect(validateDisplayName('🚀'.repeat(51))).toBe(
      'Display name must be at most 50 characters.',
    );
  });

  it('enforces the 300-character bio limit aligned with backend ProfileUpdate (code-point count)', () => {
    expect(BIO_MAX_LENGTH).toBe(300);
    expect(validateBio('a'.repeat(300))).toBeNull();
    expect(validateBio('🚀'.repeat(300))).toBeNull();
    expect(validateBio('a'.repeat(301))).toBe('Bio must be at most 300 characters.');
    expect(validateBio('🚀'.repeat(301))).toBe('Bio must be at most 300 characters.');
  });

  it('validates avatar MIME type (PNG, JPEG, WebP) and 5 MiB size limit', () => {
    expect(validateAvatarFile({ type: 'image/png', size: 1024 })).toBeNull();
    expect(validateAvatarFile({ type: 'IMAGE/WEBP', size: AVATAR_MAX_BYTES })).toBeNull();
    expect(validateAvatarFile({ type: 'image/jpeg', size: 2048 })).toBeNull();

    expect(validateAvatarFile({ type: 'image/svg+xml', size: 1024 })).toMatch(
      /PNG, JPEG, or WebP/i,
    );
    expect(validateAvatarFile({ type: 'image/png', size: 0 })).toMatch(/empty/i);
    expect(validateAvatarFile({ type: 'image/png', size: AVATAR_MAX_BYTES + 1 })).toMatch(/5 MB/i);
  });
});
