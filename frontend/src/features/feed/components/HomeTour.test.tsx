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
  for (let i = 0; i < 5; i++) press('Next');
  expect(screen.getByText(/explore the rest of AI Connect/)).toBeVisible();
  press('Finish');
  expect(close).toHaveBeenCalledTimes(1);
});
it.each(['Skip tour', 'Close tour', 'Escape'])('can dismiss the guide with %s', (name) => {
  const close = vi.fn();
  render(<HomeTour close={close} />);
  if (name === 'Escape')
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  else press(name);
  expect(close).toHaveBeenCalledTimes(1);
});
