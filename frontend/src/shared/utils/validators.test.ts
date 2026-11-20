import { describe, expect, it } from 'vitest';
import { normalizeProfilePath } from './validators';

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
