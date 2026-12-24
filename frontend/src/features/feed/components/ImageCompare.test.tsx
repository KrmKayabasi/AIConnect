import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ImageCompare } from './ImageCompare';
import { useMediaUploads } from '../hooks/useMediaUploads';
import { uploadMedia } from '../api/feedApi';
import type { MediaResponse } from '@/types/feed';
vi.mock('../api/feedApi', () => ({ uploadMedia: vi.fn() }));
const images: MediaResponse[] = ['a', 'b', 'c'].map((id) => ({
  id,
  kind: 'image',
  url: '/' + id + '.jpg',
  content_type: 'image/jpeg',
  size_bytes: 32,
}));
it('keeps different images on each side, preserves zoom and shows failed loads', () => {
  const { container } = render(<ImageCompare images={images} initial={2} />);
  const a = screen.getByLabelText('Image A'),
    b = screen.getByLabelText('Image B');
  expect(a).toHaveValue('2');
  expect(b).toHaveValue('0');
  fireEvent.change(a, { target: { value: '0' } });
  expect(b).toHaveValue('2');
  fireEvent.change(screen.getByRole('slider', { name: /Zoom/ }), { target: { value: '2.5' } });
  fireEvent.change(screen.getByLabelText('Comparison divider'), { target: { value: '63' } });
  expect(screen.getByLabelText('Comparison divider')).toHaveAttribute(
    'aria-valuetext',
    '63% image A',
  );
  expect(container.querySelector('.ab-window')).toHaveStyle({ '--zoom': '2.5' });
  fireEvent.error(screen.getByAltText('Image 1'));
  expect(screen.getByText('Image unavailable')).toBeVisible();
  fireEvent.change(a, { target: { value: '1' } });
  expect(screen.queryByText('Image unavailable')).toBeNull();
});
it('submits files in the chosen order even when the final upload finishes late', async () => {
  let finish!: (value: MediaResponse) => void;
  vi.mocked(uploadMedia)
    .mockResolvedValueOnce(images[0])
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
  const { result } = renderHook(() => useMediaUploads());
  act(() => {
    result.current.addFiles(
      ['a', 'b'].map((n) => new File(['x'], n + '.jpg', { type: 'image/jpeg' })),
    );
  });
  await waitFor(() => expect(result.current.mediaIds).toEqual(['a']));
  const id = result.current.items[1].localId;
  act(() => result.current.reorder(id, 0));
  await act(async () => finish(images[1]));
  expect(result.current.mediaIds).toEqual(['b', 'a']);
  act(() => result.current.reorder(id, -1));
  expect(result.current.mediaIds).toEqual(['b', 'a']);
  expect(uploadMedia).toHaveBeenCalledTimes(2);
});
