import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MarkdownContent } from '@/components/ui';
it('visualizes compatible metrics and switches back to the intact table', () => {
  const table = [
    '|Model|Throughput|Delta|Notes|',
    '|---|---|---|---|',
    '|One|5 fps|−10%|a|',
    '|Two|10 fps|30%|b|',
  ].join('\n');
  render(<MarkdownContent content={table} />);
  fireEvent.click(screen.getByRole('button', { name: 'Visualize' }));
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getAllByRole('option')).toHaveLength(2);
  const bars = screen.getByRole('group', { name: 'Throughput' });
  expect(within(bars).getByText('5 fps')).toBeVisible();
  expect(bars.querySelector('i')).toHaveStyle({ width: '50%' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Metric' }), { target: { value: '2' } });
  const delta = screen.getByRole('group', { name: 'Delta' });
  expect(delta.querySelector('i')).toHaveStyle({ left: '0%', width: '25%' });
  expect(delta.querySelectorAll('i')[1]).toHaveStyle({ left: '25%', width: '75%' });
  fireEvent.click(screen.getByRole('button', { name: 'Show table' }));
  expect(within(screen.getByRole('table')).getByText('Notes')).toBeVisible();
});
it.each([
  ['1 ms', '2 s'],
  ['', '5'],
  ['1e999', '1'],
  ['1', 'NaN'],
])('does not plot %s against %s', (a, b) => {
  render(<MarkdownContent content={['Name | X', '---|---', 'A|' + a, 'B|' + b].join('\n')} />);
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.queryByText('Visualize')).toBeNull();
});
