import { describe, expect, it } from 'vitest';
import { validateMediaSelection } from './mediaRules';

const MIB = 1024 * 1024;

function makeFile(name: string, type: string, size = 1024): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('validateMediaSelection (composer rules, before upload)', () => {
  it('accepts up to four images', () => {
    const files = [1, 2, 3, 4].map((n) => makeFile(`shot-${n}.png`, 'image/png'));
    const result = validateMediaSelection([], files);
    expect(result.accepted).toHaveLength(4);
    expect(result.rejected).toEqual([]);
  });

  it('refuses a fifth image', () => {
    const result = validateMediaSelection(
      ['image', 'image', 'image', 'image'],
      [makeFile('shelf-05.jpg', 'image/jpeg')],
    );
    expect(result.accepted).toEqual([]);
    expect(result.rejected).toEqual([
      { fileName: 'shelf-05.jpg', reason: 'A post can have up to 4 images.' },
    ]);
  });

  it('refuses mixing images and a video in one selection', () => {
    const result = validateMediaSelection(
      [],
      [makeFile('chart.png', 'image/png'), makeFile('demo.mp4', 'video/mp4')],
    );
    expect(result.accepted.map((item) => item.file.name)).toEqual(['chart.png']);
    expect(result.rejected).toEqual([
      { fileName: 'demo.mp4', reason: 'A post can have images or a video, not both.' },
    ]);
  });

  it('refuses an image when the draft already has a video, and a second video', () => {
    expect(
      validateMediaSelection(['video'], [makeFile('a.png', 'image/png')]).rejected[0]?.reason,
    ).toBe('A post can have images or a video, not both.');
    expect(
      validateMediaSelection(['video'], [makeFile('b.mp4', 'video/mp4')]).rejected[0]?.reason,
    ).toBe('A post can have one video.');
  });

  it('refuses oversized files with the size and the limit', () => {
    const result = validateMediaSelection(
      [],
      [
        makeFile('raw-scan.png', 'image/png', 14.2 * MIB),
        makeFile('long.mp4', 'video/mp4', 120 * MIB),
      ],
    );
    expect(result.accepted).toEqual([]);
    expect(result.rejected.map((item) => item.reason)).toEqual([
      '14.2 MB. Images can be up to 10 MB.',
      '120 MB. Videos can be up to 100 MB.',
    ]);
  });

  it('refuses unsupported types', () => {
    const result = validateMediaSelection([], [makeFile('anim.gif', 'image/gif')]);
    expect(result.rejected[0]?.reason).toMatch(/not supported/);
  });
});
