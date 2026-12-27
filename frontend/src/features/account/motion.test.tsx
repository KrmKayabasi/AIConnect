import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthLayout } from '@/layouts/AuthLayout';
import { ThemeSwitch } from '@/components/motion/ThemeSwitch';
import { AuthProvider } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';

afterEach(() => {
  delete document.documentElement.dataset.bsTheme;
  localStorage.removeItem('aic.theme');
});

function renderForm(handler = vi.fn()) {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<LoginPage onSubmitLogin={handler} />} />
              <Route path="/register" element={<RegisterPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return container;
}

it('shields both password fields even without WebGL or with the password revealed', async () => {
  const root = renderForm();
  fireEvent.click(screen.getByRole('link', { name: /create an account/i }));
  await screen.findByRole('heading', { name: 'Create your account' });
  const fields = root.querySelectorAll('input[autocomplete="new-password"]');
  expect(fields).toHaveLength(2);
  for (const field of fields) {
    fireEvent.focus(field);
    expect(root.querySelector('.pilot')).toHaveAttribute('data-hidden', 'true');
    fireEvent.blur(field);
    expect(root.querySelector('.pilot')).toHaveAttribute('data-hidden', 'false');
  }
  fireEvent.click(screen.getByRole('button', { name: /^show password$/i }));
  expect(fields[0]).toHaveAttribute('type', 'text');
  fireEvent.focus(fields[0]);
  expect(root.querySelector('.pilot')).toHaveAttribute('data-hidden', 'true');
});

it('only escalates after rejected credentials, stops at level three and resets on navigation', async () => {
  const submit = vi.fn().mockRejectedValueOnce({ status: 503 }).mockRejectedValue({ status: 401 });
  const root = renderForm(submit);
  const stage = root.querySelector('.orbit-stage');
  fireEvent.change(root.querySelector('#login-identifier')!, { target: { value: 'orbit' } });
  for (const level of [0, 1, 2, 3, 3]) {
    fireEvent.change(root.querySelector('#login-password')!, {
      target: { value: 'example-input' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Sign in form' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        level ? 'Invalid username' : 'Sign-in unavailable',
      ),
    );
    expect(stage).toHaveAttribute('data-mood', String(level));
  }
  fireEvent.click(screen.getByRole('link', { name: /create an account/i }));
  expect(root.querySelector('.orbit-stage')).toHaveAttribute('data-mood', '0');
});

it('switches the entire document, remembers the theme and follows other tabs', () => {
  render(<ThemeSwitch />);
  const button = screen.getByRole('switch', { name: 'Dark mode' });
  fireEvent.click(button);
  expect(button).toBeChecked();
  expect(document.documentElement.dataset.bsTheme).toBe('dark');
  expect(localStorage.getItem('aic.theme')).toBe('dark');
  localStorage.setItem('aic.theme', 'light');
  fireEvent(window, new StorageEvent('storage', { key: 'aic.theme' }));
  expect(button).not.toBeChecked();
  expect(document.documentElement.dataset.bsTheme).toBe('light');
});

it('still changes theme when browser storage is unavailable', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  render(<ThemeSwitch />);
  fireEvent.click(screen.getByRole('switch'));
  expect(document.documentElement.dataset.bsTheme).toBe('dark');
});

it('greets a click and still protects the password field during the animation', () => {
  const root = renderForm();
  const stage = root.querySelector('.orbit-stage');
  fireEvent.click(screen.getByRole('button', { name: 'Say hi to the mascot' }));
  expect(stage).toHaveAttribute('data-cheering', 'true');
  fireEvent.focus(root.querySelector('#login-password')!);
  expect(stage).toHaveAttribute('data-mood', 'private');
});

it('personalizes the registration sign, then switches to the plane and privacy lock', async () => {
  const root = renderForm();
  fireEvent.click(screen.getByRole('link', { name: /create an account/i }));
  await screen.findByRole('heading', { name: 'Create your account' });
  expect(root.querySelector('.welcome-trail')).toHaveTextContent('Welcome!');
  fireEvent.input(root.querySelector('#register-username')!, { target: { value: 'sky_pilot' } });
  expect(root.querySelector('.welcome-trail')).toHaveTextContent('@sky_pilot');
  fireEvent.focus(root.querySelector('#register-email')!);
  expect(root.querySelector('.mail-flight')).toBeInTheDocument();
  fireEvent.focus(root.querySelector('#register-password')!);
  expect(root.querySelector('.privacy-lock')).toBeInTheDocument();
  expect(root.querySelector('.mail-flight')).toBeNull();
});
