import { describe, expect, it } from 'vitest';

import { formatPostClock, formatPostDate } from './postFormat';

describe('formatPostClock', () => {
  const now = new Date(2026, 11, 23, 18, 0);

  it('shows only the time for a post from today', () => {
    expect(formatPostClock(new Date(2026, 11, 23, 9, 5).toISOString(), now)).toBe('09:05');
  });

  it('adds the day for an older post', () => {
    expect(formatPostClock(new Date(2026, 11, 22, 22, 10).toISOString(), now)).toBe(
      '22 Dec, 22:10',
    );
  });

  it('adds the year for a post from another year', () => {
    expect(formatPostClock(new Date(2025, 11, 22, 22, 10).toISOString(), now)).toBe(
      '22 Dec 2025, 22:10',
    );
  });

  it('returns an empty string for an invalid date', () => {
    expect(formatPostClock('not-a-date', now)).toBe('');
  });
});

describe('formatPostDate', () => {
  it('keeps the day for a post from today', () => {
    const now = new Date(2026, 11, 23, 18, 0);
    expect(formatPostDate(new Date(2026, 11, 23, 9, 5).toISOString(), now)).toBe('23 Dec, 09:05');
  });
});
