import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from './context/AuthContext';
import { resetMockOwnProfile } from './api/accountMocks';
import { EditProfilePage } from './pages/EditProfilePage';
import { LoginPage, type LoginPageProps } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage, type RegisterPageProps } from './pages/RegisterPage';
import { SettingsPage, type SettingsPageProps } from './pages/SettingsPage';

function renderAccountRoutes(
  initialEntries: Array<string | { pathname: string; state?: unknown }>,
  options?: {
    registerProps?: RegisterPageProps;
    loginProps?: LoginPageProps;
    settingsProps?: SettingsPageProps;
  },
) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <div>Home Feed Stub</div> },
      { path: '/register', element: <RegisterPage {...options?.registerProps} /> },
      { path: '/login', element: <LoginPage {...options?.loginProps} /> },
      { path: '/profile', element: <ProfilePage /> },
      { path: '/u/:username', element: <ProfilePage /> },
      { path: '/profile/edit', element: <EditProfilePage /> },
      { path: '/settings', element: <SettingsPage {...options?.settingsProps} /> },
    ],
    { initialEntries },
  );

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );

  return router;
}

describe('WBS-4.4a account pages and forms', () => {
  beforeEach(() => {
    resetMockOwnProfile();
  });

  describe('RegisterPage (Sign up — FR-01, UC-01)', () => {
    it('does not render a display name field and toggles password visibility', () => {
      renderAccountRoutes(['/register']);

      expect(screen.queryByLabelText(/display name/i)).not.toBeInTheDocument();
      expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/e-mail/i)).toBeInTheDocument();

      const passwordInput = screen.getByLabelText(/^password/i);
      expect(passwordInput).toHaveAttribute('type', 'password');

      const showButtons = screen.getAllByRole('button', { name: /show password/i });
      fireEvent.click(showButtons[0]);
      expect(passwordInput).toHaveAttribute('type', 'text');
    });

    it('shows required validation messages when submitted empty and links them via aria-describedby', () => {
      renderAccountRoutes(['/register']);

      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(screen.getByText('Username is required.')).toBeInTheDocument();
      expect(screen.getByText('E-mail address is required.')).toBeInTheDocument();
      expect(screen.getByText('Password is required.')).toBeInTheDocument();
      expect(screen.getByText('Password confirmation is required.')).toBeInTheDocument();

      const usernameInput = screen.getByLabelText(/username/i);
      expect(usernameInput).toHaveAttribute('aria-invalid', 'true');
      expect(usernameInput).toHaveAttribute(
        'aria-describedby',
        'register-username-hint register-username-error',
      );
    });

    it('validates username pattern, email format, password rules, and confirmation mismatch', () => {
      renderAccountRoutes(['/register']);

      fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'ab!' } });
      fireEvent.change(screen.getByLabelText(/e-mail/i), { target: { value: 'not-an-email' } });
      fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'short' } });
      fireEvent.change(screen.getByLabelText(/^confirm password/i), {
        target: { value: 'different' },
      });

      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(
        screen.getByText(
          'Username must be 3–30 characters using only letters, numbers, and underscores.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByText('Enter a valid e-mail address.')).toBeInTheDocument();
      expect(
        screen.getByText('Password must be between 8 and 128 characters.'),
      ).toBeInTheDocument();
      expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    });

    it('displays an API field error on the matching field', async () => {
      const onSubmitRegister = vi.fn(async () => {
        throw {
          status: 422,
          code: 'validation_error',
          detail: 'Request validation failed.',
          errors: [{ field: 'username', message: 'Username is already taken.' }],
        };
      });

      renderAccountRoutes(['/register'], {
        registerProps: { onSubmitRegister },
      });

      fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'alperen' } });
      fireEvent.change(screen.getByLabelText(/e-mail/i), {
        target: { value: 'alperen@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'SafePass123!' },
      });
      fireEvent.change(screen.getByLabelText(/^confirm password/i), {
        target: { value: 'SafePass123!' },
      });

      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(await screen.findByText('Username is already taken.')).toBeInTheDocument();
      expect(screen.getByLabelText(/username/i)).toHaveAttribute('aria-invalid', 'true');
    });

    it('keeps username and e-mail but clears password fields on a service error', async () => {
      const onSubmitRegister = vi.fn(async () => {
        throw {
          status: 503,
          code: 'service_unavailable',
          detail: 'Account registration service is temporarily unavailable.',
        };
      });

      renderAccountRoutes(['/register'], {
        registerProps: { onSubmitRegister },
      });

      const usernameInput = screen.getByLabelText(/username/i) as HTMLInputElement;
      const emailInput = screen.getByLabelText(/e-mail/i) as HTMLInputElement;
      const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;
      const confirmInput = screen.getByLabelText(/^confirm password/i) as HTMLInputElement;

      fireEvent.change(usernameInput, { target: { value: 'oguzhan_g' } });
      fireEvent.change(emailInput, { target: { value: 'oguzhan@example.com' } });
      fireEvent.change(passwordInput, { target: { value: 'StrongSecret99' } });
      fireEvent.change(confirmInput, { target: { value: 'StrongSecret99' } });

      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(
        await screen.findByText('Account registration service is temporarily unavailable.'),
      ).toBeInTheDocument();
      expect(usernameInput.value).toBe('oguzhan_g');
      expect(emailInput.value).toBe('oguzhan@example.com');
      expect(passwordInput.value).toBe('');
      expect(confirmInput.value).toBe('');
    });

    it('locks the submit button against double submission and redirects to sign-in with confirmation', async () => {
      let resolveSubmit: (() => void) | undefined;
      const onSubmitRegister = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveSubmit = resolve;
          }),
      );

      renderAccountRoutes(['/register'], {
        registerProps: { onSubmitRegister },
      });

      fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'new_member' } });
      fireEvent.change(screen.getByLabelText(/e-mail/i), {
        target: { value: 'new_member@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'ValidPassword123' },
      });
      fireEvent.change(screen.getByLabelText(/^confirm password/i), {
        target: { value: 'ValidPassword123' },
      });

      const form = screen.getByRole('form', { name: /sign up form/i });
      const submitBtn = screen.getByRole('button', { name: /create account/i });

      fireEvent.click(submitBtn);
      fireEvent.submit(form);

      expect(onSubmitRegister).toHaveBeenCalledTimes(1);
      expect(submitBtn).toBeDisabled();

      resolveSubmit?.();

      expect(
        await screen.findByText(
          'Account created successfully. Please sign in with your new credentials.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    });
  });

  describe('LoginPage (Sign in — FR-02, UC-02)', () => {
    it('renders one "Username or e-mail" field and shows required field messages when empty', () => {
      renderAccountRoutes(['/login']);

      expect(screen.getByLabelText(/username or e-mail/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

      expect(screen.getByText('Username or e-mail is required.')).toBeInTheDocument();
      expect(screen.getByText('Password is required.')).toBeInTheDocument();
    });

    it('shows one generic error on 401 invalid credentials without marking a specific field', async () => {
      const onSubmitLogin = vi.fn(async () => {
        throw {
          status: 401,
          code: 'invalid_credentials',
          detail: 'Invalid credentials.',
        };
      });

      renderAccountRoutes(['/login'], {
        loginProps: { onSubmitLogin },
      });

      fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
        target: { value: 'alperen' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'wrong-pass' },
      });

      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

      expect(await screen.findByText('Invalid username/e-mail or password.')).toBeInTheDocument();
      expect(screen.getByLabelText(/username or e-mail/i)).not.toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(screen.getByLabelText(/^password/i)).not.toHaveAttribute('aria-invalid', 'true');
    });

    it('shows a "try again in N minutes" message on 429 rate-limited responses from Retry-After', async () => {
      const onSubmitLogin = vi.fn(async () => {
        throw {
          status: 429,
          code: 'rate_limited',
          retryAfter: 180,
        };
      });

      renderAccountRoutes(['/login'], {
        loginProps: { onSubmitLogin },
      });

      fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
        target: { value: 'alperen@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'wrong-pass' },
      });

      fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

      expect(await screen.findByText('Please try again in 3 minutes.')).toBeInTheDocument();
      expect(screen.getByText('Too many sign-in attempts')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeDisabled();
    });

    it('shows a session expired message when redirected after a failed refresh', () => {
      renderAccountRoutes(['/login?reason=session-expired']);

      expect(screen.getByText('Session expired')).toBeInTheDocument();
      expect(
        screen.getByText('Your session has expired. Please sign in again to continue.'),
      ).toBeInTheDocument();
    });

    it('locks the submit button against double submission', async () => {
      let resolveLogin: (() => void) | undefined;
      const onSubmitLogin = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveLogin = resolve;
          }),
      );

      renderAccountRoutes(['/login'], {
        loginProps: { onSubmitLogin },
      });

      fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
        target: { value: 'alperen' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'SecretPass123' },
      });

      const form = screen.getByRole('form', { name: /sign in form/i });
      const submitBtn = screen.getByRole('button', { name: /^log in$/i });

      fireEvent.click(submitBtn);
      fireEvent.submit(form);

      expect(onSubmitLogin).toHaveBeenCalledTimes(1);
      expect(submitBtn).toBeDisabled();

      resolveLogin?.();
      await waitFor(() => {
        expect(screen.getByText('Home Feed Stub')).toBeInTheDocument();
      });
    });
  });

  describe('ProfilePage, EditProfilePage and SettingsPage states and interactions', () => {
    it('renders a member profile from the API with their posts and a Follow button', async () => {
      const profile = {
        id: 'e12d08af-a4c4-438c-a27b-1d034bc8e3fe',
        username: 'mira',
        display_name: 'Mira Chen',
        bio: 'Retrieval and evaluation for LLM apps.',
        avatar_url: null,
        interest_tags: [{ id: 't1', name: 'Retrieval', slug: 'retrieval' }],
        follower_count: 1208,
        following_count: 64,
        followed_by_me: false,
      };
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          const json = (body: unknown, status = 200) =>
            Promise.resolve(
              new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
              }),
            );
          if (url.includes('/users/by-username/mira')) {
            return json(profile);
          }
          if (url.includes(`/users/${profile.id}/posts`)) {
            return json({
              items: [
                {
                  id: 'p1',
                  author: { ...profile, followed_by_me: false },
                  body: 'Your eval set leaks if you dedupe after the split.',
                  media: [],
                  created_at: new Date().toISOString(),
                  edited_at: new Date().toISOString(),
                  community_id: null,
                  ai_assisted: false,
                  like_count: 0,
                  comment_count: 0,
                  liked_by_me: false,
                },
              ],
              next_cursor: null,
            });
          }
          return json({ detail: 'Invalid or expired refresh token.', code: 'token_invalid' }, 401);
        }),
      );

      renderAccountRoutes(['/u/mira']);

      expect(await screen.findByRole('heading', { name: 'Mira Chen' })).toBeInTheDocument();
      expect(
        await screen.findByText('Your eval set leaks if you dedupe after the split.'),
      ).toBeInTheDocument();
      expect(screen.getByText('· edited')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Follow Mira Chen' })).toBeInTheDocument();
      expect(screen.getByText('1,208')).toBeInTheDocument();
      expect(screen.getByText('Retrieval')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    });

    it('shows Profile unavailable for an unknown member', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          Promise.resolve(
            new Response(JSON.stringify({ detail: 'User not found.', code: 'not_found' }), {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            }),
          ),
        ),
      );

      renderAccountRoutes(['/u/nobody']);

      expect(
        await screen.findByRole('heading', { name: 'Profile unavailable' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to feed' })).toHaveAttribute('href', '/');
    });

    it('shows post skeletons while the profile loads', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.includes('/users/by-username/mira')) {
            return new Promise<Response>(() => undefined);
          }
          return Promise.resolve(
            new Response(JSON.stringify({ detail: 'Expired.', code: 'token_invalid' }), {
              status: 401,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }),
      );

      renderAccountRoutes(['/u/mira']);

      expect(await screen.findByLabelText('Loading posts')).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByLabelText('Loading profile')).toBeInTheDocument();
    });

    it('drops the loading skeletons once the profile fails to load', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          const failed = url.includes('/users/by-username/mira');
          return Promise.resolve(
            new Response(
              JSON.stringify(
                failed
                  ? { detail: 'Unavailable.', code: 'service_unavailable' }
                  : { detail: 'Expired.', code: 'token_invalid' },
              ),
              { status: failed ? 503 : 401, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }),
      );

      renderAccountRoutes(['/u/mira']);

      // useProfile retries a non-404 failure once before giving up.
      expect(
        await screen.findByText('Could not load profile', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'mira' })).toBeInTheDocument();
      expect(screen.queryByLabelText('Loading profile')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Loading posts')).not.toBeInTheDocument();
      expect(document.querySelector('[aria-busy="true"]')).toBeNull();
      expect(document.querySelector('.aic-skeleton')).toBeNull();
    });

    it('shows read-only username and e-mail on EditProfilePage and supports default, empty, loading, and error states', () => {
      renderAccountRoutes(['/profile/edit']);

      const usernameField = screen.getByLabelText(/username/i);
      const emailField = screen.getByLabelText(/e-mail/i);
      expect(usernameField).toHaveAttribute('readonly');
      expect(emailField).toHaveAttribute('readonly');

      const displayNameField = screen.getByLabelText(/display name/i);
      fireEvent.change(displayNameField, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByText('Display name is required.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Empty' }));
      expect(screen.getByRole('heading', { name: 'Complete your profile' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Loading' }));
      expect(screen.getByText('Loading profile editor...')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Error' }));
      expect(screen.getByText('Could not load profile editor')).toBeInTheDocument();
    });

    it('renders SettingsPage states and opens ConfirmModal for Delete account', async () => {
      renderAccountRoutes(['/settings']);

      expect(screen.getByRole('heading', { name: 'Account settings' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Empty' }));
      expect(
        screen.getByRole('heading', { name: 'No custom account preferences saved' }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Loading' }));
      expect(screen.getByText('Loading account settings...')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Error' }));
      expect(screen.getByText('Could not load account settings')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Default' }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));

      const dialog = screen.getByRole('dialog', { name: 'Delete your account permanently?' });
      expect(dialog).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));

      expect(
        await screen.findByText('Your account has been permanently deleted.'),
      ).toBeInTheDocument();
    });
  });
});
