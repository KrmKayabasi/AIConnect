import { describe, expect, it } from 'vitest';

import { formatPostDate } from './postFormat';

describe('formatPostDate', () => {
  it('keeps the day for a post from today', () => {
    const now = new Date(2026, 11, 23, 18, 0);
    expect(formatPostDate(new Date(2026, 11, 23, 9, 5).toISOString(), now)).toBe('23 Dec, 09:05');
  });
});
