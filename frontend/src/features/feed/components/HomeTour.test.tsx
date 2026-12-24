import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { HomeTour } from './HomeTour';

beforeEach(() => {
  const proto = HTMLDialogElement.prototype;
  const { showModal, close } = proto;
  proto.showModal = function () {
    this.open = true;
  };
  proto.close = function () {
    this.open = false;
  };
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  return () => {
    proto.showModal = showModal;
    proto.close = close;
    scroll.mockRestore();
  };
});
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('keeps the whole first post lit when media loads and moves the guide out of its way', () => {
  render(
    <main id="aic-main">
      <div data-testid="post" data-tour-feed="post" />
      <HomeTour close={vi.fn()} />
    </main>,
  );
  const dialog = screen.getByRole('dialog');
  const card = dialog.querySelector<HTMLElement>('.tour-sheet')!;
  const light = dialog.querySelector<HTMLElement>('.tour-light')!;
  const post = screen.getByTestId('post');
  Object.defineProperties(dialog, { clientWidth: { value: 1280 }, clientHeight: { value: 800 } });
  Object.defineProperties(card, { offsetWidth: { value: 308 }, offsetHeight: { value: 300 } });
  let height = 160;
  vi.spyOn(post, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(268, 100, 648, height),
  );
  for (let i = 0; i < 3; i++) press('Next');
  expect(light.style.height).toBe('172px');
  expect(card.dataset.side).toBe('below');

  height = 560;
  fireEvent.resize(window);
  expect(light.style.height).toBe('572px');
  expect(card.dataset.side).toBe('right');
  expect(parseFloat(card.style.left)).toBeGreaterThan(268 + 648);
});

it('lets the user go backwards, navigate with arrows and finish at the avatar', () => {
  const close = vi.fn();
  render(<HomeTour close={close} />);
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  press('Next');
  expect(screen.getByText('Share a moment')).toBeVisible();
  press('Back');
  const dialog = screen.getByRole('dialog', { name: 'Home tour' });
  fireEvent.keyDown(dialog, { key: 'ArrowRight' });
  expect(screen.getByText('Share a moment')).toBeVisible();
  fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
  expect(screen.getByText('Welcome home!')).toBeVisible();
  for (const name of [
    'Share a moment',
    'Stuck on the first line?',
    'Your feed, your people',
    'Suggested for you',
    'Find your people',
    'Home',
    'Explore',
    'Articles',
    'Issues',
    'Communities',
    'Saved',
    'Profile',
    'Post',
    'Over to you!',
  ]) {
    press('Next');
    expect(screen.getByRole('heading', { name })).toBeVisible();
  }
  expect(screen.getByText(/explore the rest of AI Connect/)).toBeVisible();
  press('Finish');
  expect(close).toHaveBeenCalledTimes(1);
});
it('opens the drawer only for menu steps and includes the admin links for admins', () => {
  render(<HomeTour isAdmin close={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  for (let i = 0; i < 6; i++) press('Next');
  expect(dialog).toHaveAttribute('data-menu', 'Main menu');
  press('Back');
  expect(dialog).not.toHaveAttribute('data-menu');
  for (let i = 0; i < 9; i++) press('Next');
  expect(dialog).toHaveAttribute('data-menu', 'Admin menu');
  expect(screen.getByRole('heading', { name: 'Review queue' })).toBeVisible();
  press('Next');
  expect(screen.getByRole('heading', { name: 'Taxonomy' })).toBeVisible();
  press('Next');
  expect(dialog).not.toHaveAttribute('data-menu');
  expect(screen.getByRole('button', { name: 'Finish' })).toBeVisible();
});
it.each(['Skip tour', 'Close tour', 'Escape'])('can dismiss the guide with %s', (name) => {
  const close = vi.fn();
  render(<HomeTour close={close} />);
  if (name === 'Escape')
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  else press(name);
  expect(close).toHaveBeenCalledTimes(1);
});
