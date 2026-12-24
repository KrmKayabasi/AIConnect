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

it.each([
  { place: 'on its right', viewport: 1440, side: 'right' },
  { place: 'over its end on a phone', viewport: 390, side: 'over' },
])('lights a whole tall post and puts the callout $place', ({ viewport, side }) => {
  const post = document.createElement('div');
  post.setAttribute('data-tour-feed', '');
  document.body.append(post);
  const width = Math.min(viewport - 24, 800);
  vi.spyOn(post, 'getBoundingClientRect').mockReturnValue(new DOMRect(12, 100, width, 700));
  const sizes = {
    clientWidth: viewport,
    clientHeight: 900,
    offsetWidth: 366,
    offsetHeight: 280,
  };
  const spies = Object.entries(sizes).map(([name, value]) =>
    vi
      .spyOn(
        name.startsWith('client') ? Element.prototype : HTMLElement.prototype,
        name as 'clientWidth',
        'get',
      )
      .mockReturnValue(value),
  );
  render(<HomeTour close={vi.fn()} />);
  for (let i = 0; i < 3; i++) press('Next');

  expect(document.querySelector<HTMLElement>('.tour-light')!.style.height).toBe('712px');
  expect(document.querySelector<HTMLElement>('.tour-sheet')!.dataset.side).toBe(side);
  spies.forEach((spy) => spy.mockRestore());
  post.remove();
});
