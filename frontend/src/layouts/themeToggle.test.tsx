import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ThemeToggle } from './ThemeToggle';

const root = document.documentElement;

describe('ThemeToggle', () => {
  afterEach(() => {
    root.removeAttribute('data-bs-theme');
    window.localStorage.clear();
  });

  it('switches the whole app to dark and back, and remembers the choice', () => {
    render(<ThemeToggle />);
    const toggle = screen.getByRole('switch', { name: 'Dark mode' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(root).toHaveAttribute('data-bs-theme', 'dark');
    expect(window.localStorage.getItem('aic.theme')).toBe('dark');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(root).toHaveAttribute('data-bs-theme', 'light');
    expect(window.localStorage.getItem('aic.theme')).toBe('light');
  });

  it('starts on when the page was opened in dark mode', () => {
    root.setAttribute('data-bs-theme', 'dark');
    render(<ThemeToggle />);
    expect(screen.getByRole('switch', { name: 'Dark mode' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('follows a change made in another tab', () => {
    render(<ThemeToggle />);
    fireEvent(
      window,
      new StorageEvent('storage', { key: 'aic.theme', newValue: 'dark', oldValue: null }),
    );
    expect(screen.getByRole('switch', { name: 'Dark mode' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(root).toHaveAttribute('data-bs-theme', 'dark');
  });
});
