import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MarkdownContent } from '@/components/ui';
import { readKey, readRatio, storagePut } from './studio';

afterEach(() => localStorage.clear());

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
it('isolates positions per viewer and article and handles malformed saved values', () => {
  const key = readKey('a', 'title');
  storagePut(key, '0.42');
  expect(readRatio(key)).toBe(0.42);
  expect(readRatio(readKey('b', 'title'))).toBe(0);
  expect(readRatio(readKey('a', 'other'))).toBe(0);
  for (const value of ['broken', '-1', '']) {
    storagePut(key, value);
    expect(readRatio(key)).toBe(0);
  }
  storagePut(key, '1.35');
  expect(readRatio(key)).toBe(1);
});
