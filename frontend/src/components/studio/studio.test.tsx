import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioControls, StudioProvider } from './StudioProvider';
import { HomeVista } from './HomeVista';
import { SaveButton } from './SaveButton';
import { Reader } from './Reader';
import { loadEntries } from './studio';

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
function Path() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
function app(userId?: string) {
  return (
    <MemoryRouter>
      <StudioProvider userId={userId}>
        <StudioControls />
        <Path />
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
it('navigates from the keyboard and safely encodes free text searches', () => {
  render(app('first'));
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const input = screen.getByRole('combobox');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByRole('status')).toHaveTextContent('/articles/new');
  fireEvent.click(screen.getByRole('button', { name: /Quick actions$/ }));
  const search = screen.getByRole('combobox');
  fireEvent.change(search, { target: { value: 'C++ & ML' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByRole('status')).toHaveTextContent('/search?q=C%2B%2B%20%26%20ML');
});
it('shares scenery between home and focus and tracks a paused session while closed', () => {
  vi.useFakeTimers();
  render(
    <MemoryRouter>
      <StudioProvider userId="test">
        <StudioControls />
        <HomeVista name="Orbit Finch" />
      </StudioProvider>
    </MemoryRouter>,
  );
  click('Next landscape');
  expect(localStorage.getItem('aic.scene')).toBe('coast');
  fireEvent.click(screen.getAllByRole('button', { name: /^Focus studio/ })[0]);
  expect(button('Ocean waves')).toHaveAttribute('aria-pressed', 'false');
  click('15 min');
  click('Start focus');
  click('Close');
  act(() => vi.advanceTimersByTime(61000));
  fireEvent.click(screen.getAllByRole('button', { name: /^Focus studio/ })[0]);
  expect(screen.getByRole('timer')).toHaveTextContent('13:59');
  click('Pause');
  act(() => vi.advanceTimersByTime(7000));
  expect(screen.getByRole('timer')).toHaveTextContent('13:59');
  click('Resume');
  act(() => vi.advanceTimersByTime(839000));
  expect(screen.getByText('Session complete')).toBeVisible();
});
it('retains reader preferences and renders Markdown in the reading view', () => {
  render(<Reader title="Model notes" content="**Result**" byline="Orbit" />);
  click('Reader');
  expect(screen.getByText('Result').tagName).toBe('STRONG');
  click('A+ Increase text size');
  click('Serif');
  click('Close');
  click('Reader');
  expect(screen.getByRole('article')).toHaveStyle({ fontSize: '1.25rem' });
  expect(button('Serif')).toHaveAttribute('aria-pressed', 'false');
});
