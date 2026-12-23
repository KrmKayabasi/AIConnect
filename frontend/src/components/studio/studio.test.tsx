import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioProvider } from './StudioProvider';
import { HomeVista } from './HomeVista';
import { SaveButton } from './SaveButton';
import { Reader } from './Reader';
import { loadEntries, Studio } from './studio';
import { useContext } from 'react';

beforeEach(() => {
  // jsdom doesn't emulate the browser's top layer.
  const proto = HTMLDialogElement.prototype;
  const { showModal, close } = proto;
  proto.showModal = function () {
    this.open = true;
  };
  proto.close = function () {
    this.open = false;
  };
  return () => {
    proto.showModal = showModal;
    proto.close = close;
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});
function app(userId?: string) {
  return (
    <MemoryRouter>
      <StudioProvider userId={userId}>
        <SaveButton kind="article" id="a1" />
        <SaveButton kind="issue" id="a1" />
        <input aria-label="Search" />
      </StudioProvider>
    </MemoryRouter>
  );
}
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));

it('preserves the shell across sign-in and isolates private lists on account changes', () => {
  const { rerender } = render(app());
  const input = screen.getByLabelText('Search');
  fireEvent.change(input, { target: { value: 'models' } });
  expect(screen.queryByRole('button', { name: 'Save article' })).toBeNull();
  rerender(app('first'));
  expect(screen.getByLabelText('Search')).toHaveValue('models');
  click('Save article');
  expect(button('Save issue')).toHaveAttribute('aria-pressed', 'false');
  expect(localStorage.getItem('aic.saved.first')).toBe(
    JSON.stringify([{ kind: 'article', id: 'a1' }]),
  );
  rerender(app('second'));
  expect(button('Save article')).toHaveAttribute('aria-pressed', 'false');
  rerender(app('first'));
  expect(button('Save article')).toHaveAttribute('aria-pressed', 'true');
  click('Save article');
  click('Undo');
  expect(button('Save article')).toHaveAttribute('aria-pressed', 'true');
});
it('restores the original position and reading progress when undoing a removal', () => {
  function MarkRead() {
    const studio = useContext(Studio)!;
    return <button onClick={() => studio.markRead({ kind: 'issue', id: 'a1' })}>Read issue</button>;
  }
  render(
    <MemoryRouter>
      <StudioProvider userId="orbit">
        <SaveButton kind="article" id="a1" />
        <SaveButton kind="issue" id="a1" />
        <MarkRead />
      </StudioProvider>
    </MemoryRouter>,
  );
  click('Save issue');
  click('Read issue');
  click('Save article');
  click('Save issue');
  const getSaved = () => loadEntries(localStorage.getItem('aic.saved.orbit'));
  expect(getSaved()).toEqual([{ kind: 'article', id: 'a1' }]);
  click('Undo');
  expect(getSaved()).toEqual([
    { kind: 'article', id: 'a1' },
    { kind: 'issue', id: 'a1', read: true },
  ]);
});
it('survives corrupt data, ignores invalid paths and synchronizes another tab', () => {
  expect(loadEntries('{bad')).toEqual([]);
  expect(loadEntries('[{"kind":"post","id":"../evil"},{"kind":"bad","id":"a1"}]')).toEqual([]);
  render(app('first'));
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'aic.saved.first',
      newValue: '[{"kind":"issue","id":"a1"}]',
    }),
  );
  expect(button('Save issue')).toHaveAttribute('aria-pressed', 'true');
});
it('reports a session-only bookmark when storage is denied', () => {
  render(app('private'));
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('unavailable');
  });
  click('Save issue');
  expect(screen.getByText('Saved in this tab only')).toBeVisible();
});
it('retains reader preferences and renders Markdown in the reading view', () => {
  render(
    <Reader
      title="Model notes"
      content="**Result** ![Graph](media:123)"
      imageUrls={{ 'media:123': 'https://example.org/chart.png' }}
      byline="Orbit"
    />,
  );
  click('Reader');
  expect(screen.getByText('Result').tagName).toBe('STRONG');
  expect(screen.getByAltText('Graph')).toHaveAttribute('src', 'https://example.org/chart.png');
  click('A+ Increase text size');
  click('Serif');
  click('Close');
  click('Reader');
  expect(screen.getByRole('article')).toHaveStyle({ fontSize: '1.25rem' });
  expect(button('Serif')).toHaveAttribute('aria-pressed', 'false');
});

it('rotates the scenery at five seconds without manual controls', () => {
  vi.useFakeTimers();
  const { container } = render(<HomeVista name="Orbit Finch" />);
  const sky = container.querySelector('.vista');
  expect(screen.queryByRole('button')).toBeNull();
  act(() => vi.advanceTimersByTime(4999));
  expect(sky).toHaveAttribute('data-scene', 'summit');
  act(() => vi.advanceTimersByTime(1));
  expect(sky).toHaveAttribute('data-scene', 'balloons');
  act(() => vi.advanceTimersByTime(60000));
  expect(sky).toHaveAttribute('data-scene', 'summit');
});
