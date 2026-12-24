import { describe, expect, it } from 'vitest';
import { readingLine } from './useArticleOutline';

describe('readingLine', () => {
  it('stays a third of the way down until the last screenful, then reaches the bottom edge', () => {
    expect(readingLine(0, 900, 5000)).toBe(300);
    expect(readingLine(3200, 900, 5000)).toBe(300);
    expect(readingLine(3650, 900, 5000)).toBe(600);
    expect(readingLine(4100, 900, 5000)).toBe(900);
  });

  it('still covers the whole screen on a page that barely scrolls', () => {
    expect(readingLine(0, 900, 1000)).toBe(300);
    expect(readingLine(100, 900, 1000)).toBe(900);
    expect(readingLine(0, 900, 900)).toBe(300);
  });
});
