import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Constellation } from './Constellation';
it('uses the real tag ids on each page and enforces the selection limit on both controls', () => {
  const toggle = vi.fn();
  const tags = Array.from({ length: 23 }, (_, i) => ({
    name: 'Interest ' + i,
    id: 'topic' + i,
    slug: 'tag' + i,
  }));
  render(
    <Constellation
      tags={tags}
      picked={new Set(['topic1'])}
      toggle={toggle}
      disabled={(id) => id === 'topic2'}
    />,
  );
  const controls = (i: number) =>
    ['Star for Interest ', 'Interest '].map((label) =>
      screen.getByRole('button', { name: label + i }),
    );
  for (const node of controls(2)) expect(node).toBeDisabled();
  for (const node of controls(1)) expect(node).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(controls(1)[0]);
  expect(toggle).toHaveBeenCalledWith('topic1');
  fireEvent.click(screen.getByRole('button', { name: /Next constellation/ }));
  fireEvent.click(controls(22)[1]);
  expect(toggle).toHaveBeenLastCalledWith('topic22');
  expect(screen.getByText('Select this star to add it.')).toBeVisible();
});
