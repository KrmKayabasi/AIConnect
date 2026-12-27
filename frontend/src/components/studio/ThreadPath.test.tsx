import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ThreadLink, ThreadPath } from './ThreadPath';

it('toggles one path at a time across the thread and ignores hover', () => {
  render(
    <ThreadPath>
      <ThreadLink author="A" id="1" />
      <div>
        <ThreadLink author="B" id="2" />
      </div>
    </ThreadPath>,
  );
  const [first, second] = screen.getAllByRole('button');
  fireEvent.mouseOver(first);
  expect(first).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(first);
  expect(first).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(second);
  expect(first).toHaveAttribute('aria-pressed', 'false');
  expect(second).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(second);
  expect(screen.queryByRole('button', { pressed: true })).toBeNull();
});
