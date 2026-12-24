import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InterestTag, PublicProfileResponse, UserResponse } from '@/types/account';
import { getAccessToken } from '@shared/api/client';
import * as accountApi from './api/accountApi';
import { resetMockOwnProfile } from './api/accountMocks';
import { AuthProvider } from './context/AuthContext';
import { EditProfilePage, type EditProfilePageProps } from './pages/EditProfilePage';
import { LoginPage, type LoginPageProps } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage, type RegisterPageProps } from './pages/RegisterPage';
import { WelcomePage } from './pages/WelcomePage';
import { consumeFirstVisit } from './firstVisit';
import { SettingsPage, type SettingsPageProps } from './pages/SettingsPage';

const AUTH_ME: UserResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

const TAG_LLM: InterestTag = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'llm',
  slug: 'llm',
};
const TAG_RAG: InterestTag = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'rag',
  slug: 'rag',
};
const TAG_VISION: InterestTag = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'object detection',
  slug: 'object-detection',
};

const OWN_PROFILE: PublicProfileResponse = {
  id: AUTH_ME.id,
  username: AUTH_ME.username,
  display_name: AUTH_ME.display_name,
  bio: 'Exploring open models.',
  avatar_url: 'https://cdn.example.com/old-avatar.webp',
  interest_tags: [TAG_LLM],
  follower_count: 12,
  following_count: 5,
  followed_by_me: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderAccountRoutes(
  initialEntries: Array<string | { pathname: string; state?: unknown }>,
  options?: {
    registerProps?: RegisterPageProps;
    loginProps?: LoginPageProps;
    editProfileProps?: EditProfilePageProps;
    settingsProps?: SettingsPageProps;
  },
) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <div>Home Feed Stub</div> },
      { path: '/welcome', element: <WelcomePage /> },
      { path: '/register', element: <RegisterPage {...options?.registerProps} /> },
      { path: '/login', element: <LoginPage {...options?.loginProps} /> },
      { path: '/profile', element: <ProfilePage /> },
      { path: '/profile/articles', element: <ProfilePage section="articles" /> },
      { path: '/profile/issues', element: <ProfilePage section="issues" /> },
      { path: '/u/:username', element: <ProfilePage /> },
      { path: '/u/:username/articles', element: <ProfilePage section="articles" /> },
      { path: '/u/:username/issues', element: <ProfilePage section="issues" /> },
      { path: '/u/:username/followers', element: <ProfilePage section="followers" /> },
      { path: '/u/:username/following', element: <ProfilePage section="following" /> },
      { path: '/profile/edit', element: <EditProfilePage {...options?.editProfileProps} /> },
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
    it('starts the Home tour after a successful first sign-in, even after a failed attempt', async () => {
      vi.spyOn(accountApi, 'register').mockResolvedValueOnce(AUTH_ME);
      vi.spyOn(accountApi, 'login')
        .mockRejectedValueOnce(new Error('Invalid password'))
        .mockResolvedValueOnce({
          access_token: 'session',
          token_type: 'bearer',
          expires_in: 900,
          user: AUTH_ME,
        });
      const router = renderAccountRoutes(['/register']);
      const put = (name: RegExp, value: string) =>
        fireEvent.change(screen.getByLabelText(name), { target: { value } });
      put(/^username/i, AUTH_ME.username);
      put(/^e-mail/i, AUTH_ME.email);
      put(/^password/i, 'ValidPassword123');
      put(/^confirm password/i, 'ValidPassword123');
      fireEvent.click(screen.getByRole('button', { name: /create account/i }));
      await screen.findByText(/Account created successfully/);
      put(/^username or e-mail/i, AUTH_ME.email);
      put(/^password/i, 'incorrect');
      const submit = screen.getByRole('button', { name: /^log in$/i });
      fireEvent.click(submit);
      await waitFor(() => expect(submit).toBeEnabled());
      expect(router.state.location.pathname).toBe('/login');
      put(/^password/i, 'ValidPassword123');
      fireEvent.click(submit);
      fireEvent.click(await screen.findByRole('link', { name: /Start Connect/i }));
      await screen.findByText('Home Feed Stub');
      expect(router.state.location.state).toEqual({ homeTour: true });
      expect(consumeFirstVisit(AUTH_ME.id)).toBe(false);
    });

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

    it('loads profile & GET /tags on EditProfilePage, sends interest_tag_ids, validates bio 300 chars, and shows API field errors on fields', async () => {
      let patchBody: unknown = null;
      let patchAttempt = 0;

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'edit-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(jsonResponse(AUTH_ME));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM, TAG_VISION, TAG_RAG] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchAttempt += 1;
            patchBody = JSON.parse(String(init.body));
            if (patchAttempt === 1) {
              return Promise.resolve(
                jsonResponse(
                  {
                    detail: 'Request validation failed.',
                    code: 'validation_error',
                    errors: [
                      {
                        field: 'display_name',
                        message: 'Display name contains disallowed control chars.',
                      },
                      { field: 'bio', message: 'Bio failed server validation.' },
                      { field: 'interest_tag_ids.0', message: 'Unknown interest tag ID.' },
                    ],
                  },
                  422,
                ),
              );
            }
            return Promise.resolve(
              jsonResponse({
                ...OWN_PROFILE,
                display_name: 'Alperen Updated',
                bio: 'New bio <script>alert(1)</script>',
                interest_tags: [TAG_LLM, TAG_RAG],
              }),
            );
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);

      const displayNameField = (await screen.findByLabelText(/display name/i)) as HTMLInputElement;
      expect(displayNameField.value).toBe('Alperen KARA');
      expect(screen.getByLabelText(/username/i)).toHaveAttribute('readonly');
      expect(screen.getByLabelText(/e-mail/i)).toHaveAttribute('readonly');
      expect(screen.getByLabelText(/^bio/i)).toHaveValue('Exploring open models.');
      expect(screen.getByText('22/300 characters.')).toBeInTheDocument();
      expect(screen.getByText(/PNG, JPEG, or WebP \(max 5 MB\)/)).toBeInTheDocument();

      // Client-side validation for empty display name and >300 char bio
      fireEvent.change(displayNameField, { target: { value: '' } });
      fireEvent.change(screen.getByLabelText(/^bio/i), { target: { value: 'a'.repeat(301) } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByText('Display name is required.')).toBeInTheDocument();
      expect(screen.getByText('Bio must be at most 300 characters.')).toBeInTheDocument();

      // Valid edits + interest picker adds tag ID from GET /tags
      fireEvent.change(displayNameField, { target: { value: 'Alperen Updated' } });
      fireEvent.change(screen.getByLabelText(/^bio/i), {
        target: { value: 'New bio <script>alert(1)</script>' },
      });

      const select = await screen.findByLabelText(/interests/i);
      await waitFor(() => {
        expect(within(select).getByRole('option', { name: 'rag' })).toBeInTheDocument();
      });
      fireEvent.change(select, { target: { value: TAG_RAG.id } });
      fireEvent.click(screen.getByRole('button', { name: '+ Add tag' }));
      expect(screen.getByRole('button', { name: 'Remove interest rag' })).toBeInTheDocument();

      // 1st submit -> server 422 field errors appear on each matching field
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(
        await screen.findByText('Display name contains disallowed control chars.'),
      ).toBeInTheDocument();
      expect(screen.getByText('Bio failed server validation.')).toBeInTheDocument();
      expect(screen.getByText('Unknown interest tag ID.')).toBeInTheDocument();
      expect(displayNameField).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText(/^bio/i)).toHaveAttribute('aria-invalid', 'true');
      expect(select).toHaveAttribute('aria-invalid', 'true');

      // 2nd submit -> succeeds and sends interest_tag_ids UUIDs (never tag names)
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(patchBody).toEqual({
        display_name: 'Alperen Updated',
        bio: 'New bio <script>alert(1)</script>',
        interest_tag_ids: [TAG_LLM.id, TAG_RAG.id],
      });
      expect(await screen.findByText('Your profile changes have been saved.')).toBeInTheDocument();
      // Bio text with <script> is safely rendered as text, never an executable script tag.
      expect(document.querySelector('script')).toBeNull();
    });

    it('shows loading and retryable error states when EditProfilePage fails to load, and guards dirty discard', async () => {
      let profileCalls = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'edit-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me')) {
            return Promise.resolve(jsonResponse(AUTH_ME));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            profileCalls += 1;
            if (profileCalls <= 2) {
              return Promise.resolve(
                jsonResponse(
                  { detail: 'Profile store offline.', code: 'service_unavailable' },
                  503,
                ),
              );
            }
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      expect(await screen.findByText('Loading profile editor...')).toBeInTheDocument();

      expect(
        await screen.findByText('Could not load profile editor', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      const displayNameField = await screen.findByLabelText(/display name/i);

      // Make form dirty -> Cancel opens Discard changes / Keep editing modal
      fireEvent.change(displayNameField, { target: { value: 'Unsaved Edit' } });
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(displayNameField).toHaveValue('Unsaved Edit');

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
      );
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
    });

    it('shows local preview on pick without calling PUT, shows Discard dialog on avatar-only Cancel, and revokes preview URL keeping old avatar on Discard', async () => {
      const createUrlSpy = vi.spyOn(URL, 'createObjectURL');
      const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL');
      const uploadSpy = vi.spyOn(accountApi, 'uploadAvatar');
      let patchCalls = 0;

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'discard-avatar-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url },
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(
              jsonResponse({ ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url }),
            );
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchCalls += 1;
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // Pick photo -> local blob: preview shown immediately, NO PUT /users/me/avatar call yet
      const validFile = new File(['pngbytes'], 'avatar.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });

      expect(uploadSpy).not.toHaveBeenCalled();
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      const previewUrl = createUrlSpy.mock.results[0]?.value as string;
      expect(previewUrl).toMatch(/^blob:/);
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        previewUrl,
      );

      // Avatar-only change -> Cancel opens Discard dialog; Keep editing keeps preview
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(revokeUrlSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        previewUrl,
      );

      // Discard -> revokes object URL, does NOT call PUT or PATCH, and old avatar is still shown
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
      );
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(document.querySelector('.aic-profile-head')).not.toBeNull();
      });
      expect(revokeUrlSpy).toHaveBeenCalledWith(previewUrl);
      expect(uploadSpy).not.toHaveBeenCalled();
      expect(patchCalls).toBe(0);

      const header = document.querySelector('.aic-profile-head') as HTMLElement;
      expect(within(header).getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );
    });

    it('marks Remove photo as pending until Save (showing Discard dialog on Cancel) and supports Keep current photo', async () => {
      const removeSpy = vi.spyOn(accountApi, 'removeAvatar').mockResolvedValue();

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'remove-discard-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url },
              }),
            );
          }
          if (url.endsWith('/users/me')) {
            return Promise.resolve(
              jsonResponse({ ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url }),
            );
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      expect(await screen.findByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // Click Remove photo -> DELETE not called yet, preview shows initials, Cancel opens Discard dialog
      fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
      expect(removeSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('SPAN');

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(
        await screen.findByRole('dialog', { name: 'Discard unsaved changes?' }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(document.querySelector('.aic-profile-head')).not.toBeNull();
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(removeSpy).not.toHaveBeenCalled();
      const header = document.querySelector('.aic-profile-head') as HTMLElement;
      expect(within(header).getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // Re-open, Remove photo -> invalid file error keeps pending removal status & Keep current photo button visible
      fireEvent.click(screen.getByRole('link', { name: 'Edit profile' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Remove photo' }));
      const badFile = new File(['<svg/>'], 'bad.svg', { type: 'image/svg+xml' });
      fireEvent.change(screen.getByLabelText(/profile photo/i), {
        target: { files: [badFile] },
      });
      expect(
        screen.getByText('Avatar must be a PNG, JPEG, or WebP image (max 5 MB).'),
      ).toBeInTheDocument();
      expect(screen.getByText('Photo will be removed when you save changes.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Keep current photo' })).toBeInTheDocument();

      // Keep current photo restores clean state (Cancel exits without dialog)
      fireEvent.click(screen.getByRole('button', { name: 'Keep current photo' }));
      expect(
        screen.queryByText('Avatar must be a PNG, JPEG, or WebP image (max 5 MB).'),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
    });

    it('falls back safely when URL.createObjectURL throws while still tracking dirty state and uploading on Save', async () => {
      vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        throw new Error('Object URL unsupported');
      });
      const uploadSpy = vi
        .spyOn(accountApi, 'uploadAvatar')
        .mockResolvedValueOnce({ avatar_url: 'https://cdn.example.com/fallback-uploaded.webp' });

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'obj-url-fallback-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url },
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(
              jsonResponse({ ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url }),
            );
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            return Promise.resolve(
              jsonResponse({
                ...OWN_PROFILE,
                avatar_url: 'https://cdn.example.com/fallback-uploaded.webp',
              }),
            );
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
      expect(screen.getByText('Current photo')).toBeInTheDocument();
      const openPicker = vi.spyOn(fileInput, 'click').mockImplementation(() => undefined);
      fireEvent.click(screen.getByRole('button', { name: 'Change photo' }));
      expect(openPicker).toHaveBeenCalledTimes(1);
      const validFile = new File(['pngbytes'], 'fallback.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });

      expect(screen.getByText('fallback.png')).toBeInTheDocument();
      expect(screen.queryByText('Current photo')).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );
      expect(uploadSpy).not.toHaveBeenCalled();

      // Still considered dirty -> Cancel prompts Discard dialog; Keep editing keeps selection
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));

      // Save uploads the selected file despite preview URL fallback
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(uploadSpy).toHaveBeenCalledTimes(1);
    });

    it('resets dirty state when picking a photo then clicking Remove photo on a null-avatar profile', async () => {
      const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL');

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'null-avatar-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: null },
              }),
            );
          }
          if (url.endsWith('/users/me')) {
            return Promise.resolve(jsonResponse({ ...AUTH_ME, avatar_url: null }));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse({ ...OWN_PROFILE, avatar_url: null }));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('SPAN');

      const validFile = new File(['pngbytes'], 'avatar.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('IMG');

      fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
      expect(revokeUrlSpy).toHaveBeenCalled();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('SPAN');

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
    });

    it('revokes replaced preview URL, blocks Back link while upload runs, skips duplicate PUT when retrying failed PATCH, and restores old avatar if DELETE fails', async () => {
      const createUrlSpy = vi.spyOn(URL, 'createObjectURL');
      const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL');
      let uploadCalls = 0;
      let patchCalls = 0;
      let uploadDeferred: {
        resolve: (value: { avatar_url: string }) => void;
        reject: (reason: unknown) => void;
      } | null = null;
      let currentAvatarUrl: string | null = OWN_PROFILE.avatar_url;

      vi.spyOn(accountApi, 'uploadAvatar').mockImplementation((_file, options) => {
        uploadCalls += 1;
        if (uploadCalls === 1) {
          return new Promise((resolve, reject) => {
            uploadDeferred = { resolve, reject };
            options?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The upload was cancelled.', 'AbortError'));
            });
          });
        }
        currentAvatarUrl = 'https://cdn.example.com/saved-before-patch-fail.webp';
        return Promise.resolve({ avatar_url: currentAvatarUrl });
      });

      const removeSpy = vi
        .spyOn(accountApi, 'removeAvatar')
        .mockRejectedValueOnce({
          status: 503,
          code: 'service_unavailable',
          detail: 'Avatar store offline.',
        })
        .mockResolvedValue();

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'edge-avatar-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: currentAvatarUrl },
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(jsonResponse({ ...AUTH_ME, avatar_url: currentAvatarUrl }));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse({ ...OWN_PROFILE, avatar_url: currentAvatarUrl }));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchCalls += 1;
            if (patchCalls === 1) {
              return Promise.resolve(
                jsonResponse({ detail: 'Profile DB busy.', code: 'service_unavailable' }, 503),
              );
            }
            return Promise.resolve(jsonResponse({ ...OWN_PROFILE, avatar_url: currentAvatarUrl }));
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      // 1) Picking file A then file B revokes file A's URL; starting upload and clicking Back link opens upload-in-progress Discard modal
      const router = renderAccountRoutes(['/profile/edit']);
      const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;

      fireEvent.change(fileInput, {
        target: { files: [new File(['a'], 'first.png', { type: 'image/png' })] },
      });
      const firstUrl = createUrlSpy.mock.results[0]?.value as string;

      fireEvent.change(fileInput, {
        target: { files: [new File(['b'], 'second.png', { type: 'image/png' })] },
      });
      const secondUrl = createUrlSpy.mock.results[1]?.value as string;
      expect(revokeUrlSpy).toHaveBeenCalledWith(firstUrl);

      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await screen.findByRole('progressbar', { name: 'Uploading profile photo' });

      fireEvent.click(screen.getByRole('link', { name: /back to profile/i }));
      const modal = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
      expect(
        within(modal).getByText(/avatar upload in progress or unsaved edits/i),
      ).toBeInTheDocument();
      fireEvent.click(within(modal).getByRole('button', { name: 'Discard changes' }));

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(revokeUrlSpy).toHaveBeenCalledWith(secondUrl);
      expect(patchCalls).toBe(0);
      expect(uploadDeferred).not.toBeNull();

      // 2) Upload succeeds then PATCH fails with 503 -> Retry retries ONLY PATCH without a duplicate upload
      fireEvent.click(screen.getByRole('link', { name: 'Edit profile' }));
      const fileInput2 = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
      fireEvent.change(fileInput2, {
        target: { files: [new File(['c'], 'third.png', { type: 'image/png' })] },
      });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(await screen.findByText('Could not save profile changes')).toBeInTheDocument();
      expect(uploadCalls).toBe(2);
      expect(patchCalls).toBe(1);

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(uploadCalls).toBe(2);
      expect(patchCalls).toBe(2);

      // 3) Remove photo -> Save when DELETE fails keeps old avatar, skips extra PATCH, and shows error
      fireEvent.click(screen.getByRole('link', { name: 'Edit profile' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Remove photo' }));
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

      expect(await screen.findByText('Avatar store offline.')).toBeInTheDocument();
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(patchCalls).toBe(2);
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/saved-before-patch-fail.webp',
      );
    });

    it('handles deferred avatar upload progress, cancellation, failed upload preserving old avatar, and removal on Save', async () => {
      let uploadDeferred: {
        resolve: (value: { avatar_url: string }) => void;
        reject: (reason: unknown) => void;
      } | null = null;
      let currentAvatarUrl: string | null = OWN_PROFILE.avatar_url;
      let patchCalls = 0;

      const uploadSpy = vi
        .spyOn(accountApi, 'uploadAvatar')
        .mockImplementation((_file, options) => {
          options?.onProgress?.({ loaded: 50, total: 100, percent: 50 });
          return new Promise((resolve, reject) => {
            uploadDeferred = { resolve, reject };
            options?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The upload was cancelled.', 'AbortError'));
            });
          });
        });
      const removeSpy = vi.spyOn(accountApi, 'removeAvatar').mockImplementation(async () => {
        currentAvatarUrl = null;
      });

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'avatar-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: currentAvatarUrl },
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(jsonResponse({ ...AUTH_ME, avatar_url: currentAvatarUrl }));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse({ ...OWN_PROFILE, avatar_url: currentAvatarUrl }));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchCalls += 1;
            return Promise.resolve(jsonResponse({ ...OWN_PROFILE, avatar_url: currentAvatarUrl }));
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // 1) Client-side invalid type keeps old avatar and does not call uploadAvatar
      const badFile = new File(['<svg/>'], 'bad.svg', { type: 'image/svg+xml' });
      fireEvent.change(fileInput, { target: { files: [badFile] } });
      expect(
        screen.getByText('Avatar must be a PNG, JPEG, or WebP image (max 5 MB).'),
      ).toBeInTheDocument();
      expect(uploadSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // 2) Valid file shows preview without uploading; Save starts upload with progress and Cancel upload aborts keeping old avatar
      const validFile = new File(['pngbytes'], 'avatar.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      expect(uploadSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).getAttribute('src')).toMatch(
        /^blob:/,
      );

      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(
        await screen.findByRole('progressbar', { name: 'Uploading profile photo' }),
      ).toHaveAttribute('aria-valuenow', '50');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
      await waitFor(() => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      });
      expect(patchCalls).toBe(0);
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // 3) Server 422 failure on Save keeps old avatar, skips PATCH, and shows field error on picker
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await act(async () => {
        uploadDeferred?.reject({
          status: 422,
          code: 'validation_error',
          detail: 'Validation failed.',
          errors: [{ field: 'file', message: 'Image exceeds the 5 MiB limit.' }],
        });
      });
      expect(await screen.findByText('Image exceeds the 5 MiB limit.')).toBeInTheDocument();
      expect(patchCalls).toBe(0);
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );

      // 4) Successful upload on Save runs PUT first then PATCH, and Remove photo runs DELETE then PATCH on Save
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await act(async () => {
        currentAvatarUrl = 'https://cdn.example.com/new-avatar.webp';
        uploadDeferred?.resolve({ avatar_url: 'https://cdn.example.com/new-avatar.webp' });
      });
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(document.querySelector('.aic-profile-head')).not.toBeNull();
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(patchCalls).toBe(1);
      expect(
        within(document.querySelector('.aic-profile-head') as HTMLElement).getByRole('img', {
          name: 'Alperen KARA avatar',
        }),
      ).toHaveAttribute('src', 'https://cdn.example.com/new-avatar.webp');

      fireEvent.click(screen.getByRole('link', { name: 'Edit profile' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Remove photo' }));
      expect(removeSpy).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await waitFor(() => {
        expect(removeSpy).toHaveBeenCalledTimes(1);
        expect(router.state.location.pathname).toBe('/profile');
        expect(document.querySelector('.aic-profile-head')).not.toBeNull();
      });
      expect(patchCalls).toBe(2);
      expect(
        within(document.querySelector('.aic-profile-head') as HTMLElement).getByRole('img', {
          name: 'Alperen KARA avatar',
        }).tagName,
      ).toBe('SPAN');
    });

    it('requires password in ConfirmModal for Delete account, keeps dialog open & user signed in on wrong password, and redirects to /login on success', async () => {
      let deletionCalls = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'settings-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(jsonResponse(AUTH_ME));
          }
          if (url.endsWith('/users/me/deletion') && init?.method === 'POST') {
            deletionCalls += 1;
            const parsedBody = JSON.parse(String(init.body)) as { password: string };
            if (parsedBody.password !== 'CorrectPass123!') {
              return Promise.resolve(
                jsonResponse({ detail: 'Invalid password.', code: 'invalid_credentials' }, 403),
              );
            }
            return Promise.resolve(jsonResponse(null, 204));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/settings']);

      expect(await screen.findByRole('heading', { name: 'Account settings' })).toBeInTheDocument();
      expect(await screen.findByText('Alperen KARA')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      const dialog = screen.getByRole('dialog', { name: 'Delete your account permanently?' });
      expect(dialog).toBeInTheDocument();

      // Empty password shows error and keeps dialog open
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));
      expect(within(dialog).getByText('Password is required.')).toBeInTheDocument();
      expect(deletionCalls).toBe(0);

      // Wrong password keeps dialog open and keeps session/token intact
      const passwordInput = within(dialog).getByLabelText(/current password/i, {
        selector: 'input',
      });
      fireEvent.change(passwordInput, { target: { value: 'WrongPass999!' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));

      expect(await within(dialog).findByText('Invalid password.')).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(deletionCalls).toBe(1);
      expect(getAccessToken()).toBe('settings-jwt');

      // Correct password deletes account, clears token, and redirects to /login with message
      fireEvent.change(passwordInput, { target: { value: 'CorrectPass123!' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));

      expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/login');
      expect(getAccessToken()).toBeNull();
      expect(deletionCalls).toBe(2);
    });

    it('preserves edits and retries after failed save, supports tags retry and 10-tag cap, and blocks link navigation when dirty', async () => {
      const elevenTags: InterestTag[] = Array.from({ length: 11 }, (_, idx) => ({
        id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
        name: `tag-${idx + 1}`,
        slug: `tag-${idx + 1}`,
      }));
      let tagCalls = 0;
      let patchCalls = 0;
      let lastPatch: unknown = null;

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'retry-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(jsonResponse(AUTH_ME));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(
              jsonResponse({
                ...OWN_PROFILE,
                interest_tags: elevenTags.slice(0, 9),
              }),
            );
          }
          if (url.endsWith('/tags')) {
            tagCalls += 1;
            if (tagCalls === 1) {
              return Promise.resolve(
                jsonResponse({ detail: 'Tags offline.', code: 'service_unavailable' }, 503),
              );
            }
            return Promise.resolve(jsonResponse({ items: elevenTags }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchCalls += 1;
            lastPatch = JSON.parse(String(init.body));
            if (patchCalls === 1) {
              return Promise.resolve(
                jsonResponse({ detail: 'Profile DB busy.', code: 'service_unavailable' }, 503),
              );
            }
            return Promise.resolve(
              jsonResponse({
                ...OWN_PROFILE,
                display_name: 'Retry Worked',
                bio: null,
                interest_tags: elevenTags.slice(0, 10),
              }),
            );
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      const displayNameField = await screen.findByLabelText(/display name/i);

      // Tags fail initially (with 1 retry), then Retry loads all 11 tags
      expect(
        await screen.findByText('Could not load interest tags', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

      const select = screen.getByLabelText(/interests/i);
      await waitFor(() => {
        expect(within(select).getByRole('option', { name: 'tag-10' })).toBeInTheDocument();
      });

      // Adding 10th tag hits the 10-tag cap
      fireEvent.change(select, { target: { value: elevenTags[9].id } });
      fireEvent.click(screen.getByRole('button', { name: '+ Add tag' }));
      expect(screen.getByText('Maximum of 10 interest tags selected.')).toBeInTheDocument();
      expect(select).toBeDisabled();

      // Clear bio (sent as null) and update display name
      fireEvent.change(displayNameField, { target: { value: 'Retry Worked' } });
      fireEvent.change(screen.getByLabelText(/^bio/i), { target: { value: '   ' } });

      // Clicking Back to profile link while dirty opens Discard changes / Keep editing modal
      fireEvent.click(screen.getByRole('link', { name: /back to profile/i }));
      const leaveDialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
      fireEvent.click(within(leaveDialog).getByRole('button', { name: 'Keep editing' }));
      expect(displayNameField).toHaveValue('Retry Worked');

      // 1st Save -> 503 preserves edits and shows Retry button; clicking Retry saves!
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(await screen.findByText('Could not save profile changes')).toBeInTheDocument();
      expect(displayNameField).toHaveValue('Retry Worked');

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
      expect(lastPatch).toEqual({
        display_name: 'Retry Worked',
        bio: null,
        interest_tag_ids: elevenTags.slice(0, 10).map((tag) => tag.id),
      });
    });

    it('handles 429 rate-limit, Enter submit, and Cancel reset inside SettingsPage Delete account modal', async () => {
      let attempt = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'settings-rl-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me')) {
            return Promise.resolve(jsonResponse(AUTH_ME));
          }
          if (url.endsWith('/users/me/deletion') && init?.method === 'POST') {
            attempt += 1;
            if (attempt === 1) {
              return Promise.resolve(
                new Response(
                  JSON.stringify({ detail: 'Too many attempts.', code: 'rate_limited' }),
                  {
                    status: 429,
                    headers: { 'Content-Type': 'application/json', 'Retry-After': '120' },
                  },
                ),
              );
            }
            return Promise.resolve(jsonResponse(null, 204));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/settings']);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
      const dialog = screen.getByRole('dialog');
      const pwInput = within(dialog).getByLabelText(/current password/i, { selector: 'input' });

      fireEvent.change(pwInput, { target: { value: 'TypedSecret1' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Reopening starts with empty password
      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      const reopened = screen.getByRole('dialog');
      const reopenedInput = within(reopened).getByLabelText(/current password/i, {
        selector: 'input',
      }) as HTMLInputElement;
      expect(reopenedInput.value).toBe('');

      // Enter key triggers submission -> 429 keeps dialog open and user signed in
      fireEvent.change(reopenedInput, { target: { value: 'Secret123!' } });
      fireEvent.keyDown(reopenedInput, { key: 'Enter' });

      expect(await within(reopened).findByText('Too many password attempts')).toBeInTheDocument();
      expect(within(reopened).getByText('Please try again in 2 minutes.')).toBeInTheDocument();
      expect(getAccessToken()).toBe('settings-rl-jwt');

      // Second attempt succeeds -> /login
      fireEvent.click(within(reopened).getByRole('button', { name: 'Delete account' }));
      expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/login');
      expect(getAccessToken()).toBeNull();
    });

    it('handles empty GET /tags, unmapped 422 save errors, post-PUT submitting state, and repeated Settings modal password focus / 503 failure', async () => {
      let resolveMeSync: ((res: Response) => void) | undefined;
      let meCalls = 0;
      let patchAttempt = 0;

      vi.spyOn(accountApi, 'uploadAvatar').mockResolvedValueOnce({
        avatar_url: 'https://cdn.example.com/synced-avatar.webp',
      });

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'edge-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            meCalls += 1;
            if (meCalls === 1) {
              return Promise.resolve(jsonResponse(AUTH_ME));
            }
            return new Promise<Response>((resolve) => {
              resolveMeSync = resolve;
            });
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchAttempt += 1;
            if (patchAttempt === 1) {
              return Promise.resolve(
                jsonResponse(
                  {
                    detail: 'Request validation failed.',
                    code: 'validation_error',
                    errors: [{ field: 'body', message: 'At least one field must be provided.' }],
                  },
                  422,
                ),
              );
            }
            return Promise.resolve(
              jsonResponse({
                ...OWN_PROFILE,
                avatar_url: 'https://cdn.example.com/synced-avatar.webp',
              }),
            );
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          if (url.endsWith('/users/me/deletion') && init?.method === 'POST') {
            return Promise.resolve(
              jsonResponse(
                { detail: 'Account service temporarily unavailable.', code: 'service_unavailable' },
                503,
              ),
            );
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
        }),
      );

      const router = renderAccountRoutes(['/profile/edit']);
      const select = (await screen.findByLabelText(/interests/i)) as HTMLSelectElement;
      await waitFor(() => {
        expect(select).toBeDisabled();
        expect(
          within(select).getByRole('option', { name: 'No interest tags available' }),
        ).toBeInTheDocument();
      });

      // Unmapped 422 field error surfaces its specific message instead of generic detail
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(await screen.findByText('At least one field must be provided.')).toBeInTheDocument();

      // On Save, avatar upload transitions out of 'uploading' once PUT resolves, while PATCH/GET sync keeps controls disabled
      const fileInput = screen.getByLabelText(/profile photo/i) as HTMLInputElement;
      const validFile = new File(['pngbytes'], 'avatar.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      });
      expect(await screen.findByText('Profile photo updated.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel upload' })).not.toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      expect(fileInput).toBeDisabled();

      await act(async () => {
        resolveMeSync?.(
          jsonResponse({ ...AUTH_ME, avatar_url: 'https://cdn.example.com/synced-avatar.webp' }),
        );
      });
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });

      // Navigate to Settings and verify repeated empty-password focus + 503 failure keeps modal & session
      await act(async () => {
        await router.navigate('/settings');
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
      const dialog = screen.getByRole('dialog');
      const pwInput = within(dialog).getByLabelText(/current password/i, { selector: 'input' });
      const confirmBtn = within(dialog).getByRole('button', { name: 'Delete account' });

      fireEvent.click(confirmBtn);
      expect(within(dialog).getByText('Password is required.')).toBeInTheDocument();
      expect(pwInput).toHaveFocus();

      confirmBtn.focus();
      expect(confirmBtn).toHaveFocus();
      fireEvent.click(confirmBtn);
      expect(pwInput).toHaveFocus();

      fireEvent.change(pwInput, { target: { value: 'CorrectPass123!' } });
      fireEvent.click(confirmBtn);
      expect(await within(dialog).findByText('Could not delete account')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Account service temporarily unavailable.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(getAccessToken()).toBe('edge-jwt');
    });

    it('renders Articles and Issues tabs with empty states (no sample data) on own and member profiles, while keeping 404/error states', async () => {
      const MIRA_PROFILE: PublicProfileResponse = {
        id: 'e12d08af-a4c4-438c-a27b-1d034bc8e3fe',
        username: 'mira',
        display_name: 'Mira Chen',
        bio: 'Retrieval evaluation.',
        avatar_url: null,
        interest_tags: [],
        follower_count: 10,
        following_count: 4,
        followed_by_me: false,
      };

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'tabs-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: AUTH_ME,
              }),
            );
          }
          if (url.endsWith('/users/me')) {
            return Promise.resolve(jsonResponse(AUTH_ME));
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/users/by-username/mira')) {
            return Promise.resolve(jsonResponse(MIRA_PROFILE));
          }
          if (url.endsWith('/users/by-username/nobody')) {
            return Promise.resolve(
              jsonResponse({ detail: 'User not found.', code: 'not_found' }, 404),
            );
          }
          if (url.endsWith('/users/by-username/broken')) {
            return Promise.resolve(
              jsonResponse({ detail: 'Unavailable.', code: 'service_unavailable' }, 503),
            );
          }
          if (url.includes('/posts') || url.includes('/articles') || url.includes('/issues')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      // Own profile tabs -> /profile/articles & /profile/issues
      const ownRouter = renderAccountRoutes(['/profile']);
      expect(await screen.findByRole('heading', { name: 'Alperen KARA' })).toBeInTheDocument();
      const tabNav = screen.getByRole('navigation', { name: 'Profile sections' });
      expect(within(tabNav).getByRole('link', { name: 'Posts' })).toBeInTheDocument();
      expect(within(tabNav).getByRole('link', { name: 'Articles' })).toBeInTheDocument();
      expect(within(tabNav).getByRole('link', { name: 'Issues' })).toBeInTheDocument();
      expect(within(tabNav).getByRole('link', { name: 'Followers' })).toBeInTheDocument();
      expect(within(tabNav).getByRole('link', { name: 'Following' })).toBeInTheDocument();

      fireEvent.click(within(tabNav).getByRole('link', { name: 'Articles' }));
      expect(await screen.findByRole('heading', { name: 'No articles yet' })).toBeInTheDocument();
      expect(ownRouter.state.location.pathname).toBe('/profile/articles');
      expect(
        screen.getByText(/published technical articles will appear here/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Practical Evaluation Checklists/i)).not.toBeInTheDocument();

      fireEvent.click(within(tabNav).getByRole('link', { name: 'Issues' }));
      expect(await screen.findByRole('heading', { name: 'No issues yet' })).toBeInTheDocument();
      expect(ownRouter.state.location.pathname).toBe('/profile/issues');
      expect(screen.getByText(/technical issues you open will appear here/i)).toBeInTheDocument();
      expect(screen.queryByText(/Stabilizing int8 quantization/i)).not.toBeInTheDocument();

      // Another member profile tabs -> /u/mira/articles & /u/mira/issues
      await act(async () => {
        await ownRouter.navigate('/u/mira');
      });
      expect(await screen.findByRole('heading', { name: 'Mira Chen' })).toBeInTheDocument();
      const memberTabNav = screen.getByRole('navigation', { name: 'Profile sections' });

      fireEvent.click(within(memberTabNav).getByRole('link', { name: 'Articles' }));
      expect(
        await screen.findByText('@mira has not published any articles yet.'),
      ).toBeInTheDocument();
      expect(ownRouter.state.location.pathname).toBe('/u/mira/articles');

      fireEvent.click(within(memberTabNav).getByRole('link', { name: 'Issues' }));
      expect(await screen.findByText('@mira has not opened any issues yet.')).toBeInTheDocument();
      expect(ownRouter.state.location.pathname).toBe('/u/mira/issues');

      // 404 on /u/nobody/articles shows Profile unavailable, never empty Articles state
      await act(async () => {
        await ownRouter.navigate('/u/nobody/articles');
      });
      expect(
        await screen.findByRole('heading', { name: 'Profile unavailable' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'No articles yet' })).not.toBeInTheDocument();

      // 503 on /u/broken/issues shows error alert, never empty Issues state
      await act(async () => {
        await ownRouter.navigate('/u/broken/issues');
      });
      expect(
        await screen.findByText('Could not load profile', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'No issues yet' })).not.toBeInTheDocument();
    });

    it('disables Save changes and Remove photo during an active avatar upload and rejects unsafe upload URLs', async () => {
      let uploadDeferred: {
        resolve: (value: { avatar_url: string }) => void;
        reject: (reason: unknown) => void;
      } | null = null;
      let patchCalls = 0;

      vi.spyOn(accountApi, 'uploadAvatar').mockImplementation((_file, options) => {
        options?.onProgress?.({ loaded: 25, total: 100, percent: 25 });
        return new Promise((resolve, reject) => {
          uploadDeferred = { resolve, reject };
        });
      });
      const removeSpy = vi.spyOn(accountApi, 'removeAvatar').mockResolvedValue();

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'concurrency-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url },
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(
              jsonResponse({ ...AUTH_ME, avatar_url: OWN_PROFILE.avatar_url }),
            );
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.endsWith('/users/me') && init?.method === 'PATCH') {
            patchCalls += 1;
            return Promise.resolve(jsonResponse(OWN_PROFILE));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      renderAccountRoutes(['/profile/edit']);
      const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
      const saveBtn = screen.getByRole('button', { name: /save changes/i });
      const removeBtn = screen.getByRole('button', { name: 'Remove photo' });
      expect(saveBtn).toBeEnabled();
      expect(removeBtn).toBeEnabled();

      // Pick a file then Save changes -> during active upload, Save changes and Remove photo become disabled and PATCH/DELETE are blocked
      const validFile = new File(['pngbytes'], 'avatar.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      fireEvent.click(saveBtn);

      expect(
        await screen.findByRole('progressbar', { name: 'Uploading profile photo' }),
      ).toHaveAttribute('aria-valuenow', '25');
      expect(saveBtn).toBeDisabled();
      expect(removeBtn).toBeDisabled();

      fireEvent.submit(screen.getByRole('form', { name: /edit profile form/i }));
      fireEvent.click(removeBtn);
      expect(patchCalls).toBe(0);
      expect(removeSpy).not.toHaveBeenCalled();

      // Unsafe avatar_url returned by server is rejected, keeping the old avatar, skipping PATCH, and re-enabling controls
      await act(async () => {
        uploadDeferred?.resolve({ avatar_url: 'javascript:alert(1)' });
      });

      expect(await screen.findByText('The uploaded photo URL is invalid.')).toBeInTheDocument();
      expect(patchCalls).toBe(0);
      expect(screen.getByRole('img', { name: 'Alperen KARA avatar' })).toHaveAttribute(
        'src',
        'https://cdn.example.com/old-avatar.webp',
      );
      expect(saveBtn).toBeEnabled();
      expect(removeBtn).toBeEnabled();
    });

    it('uses authoritative null avatar_url from profile over stale AuthContext avatarUrl, shows loading on non-posts tabs, and exits cleanly when unmodified', async () => {
      let resolveMiraProfile: ((res: Response) => void) | undefined;

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/auth/refresh')) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'sync-jwt',
                token_type: 'bearer',
                expires_in: 900,
                user: { ...AUTH_ME, avatar_url: 'https://cdn.example.com/stale-auth-avatar.webp' },
              }),
            );
          }
          if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
            return Promise.resolve(
              jsonResponse({
                ...AUTH_ME,
                avatar_url: 'https://cdn.example.com/stale-auth-avatar.webp',
              }),
            );
          }
          if (url.endsWith('/users/by-username/alperen')) {
            return Promise.resolve(jsonResponse({ ...OWN_PROFILE, avatar_url: null }));
          }
          if (url.endsWith('/users/by-username/mira')) {
            return new Promise<Response>((resolve) => {
              resolveMiraProfile = resolve;
            });
          }
          if (url.endsWith('/tags')) {
            return Promise.resolve(jsonResponse({ items: [TAG_LLM] }));
          }
          if (url.includes(`/users/${AUTH_ME.id}/posts`) || url.includes('/articles')) {
            return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
          }
          return Promise.resolve(jsonResponse({ detail: 'Unexpected' }, 500));
        }),
      );

      // 1) Loading indicator shown on non-posts tabs like /u/mira/articles while profile loads
      const memberRouter = renderAccountRoutes(['/u/mira/articles']);
      expect(await screen.findByLabelText('Loading articles')).toHaveAttribute('aria-busy', 'true');
      await act(async () => {
        resolveMiraProfile?.(
          jsonResponse({
            id: 'e12d08af-a4c4-438c-a27b-1d034bc8e3fe',
            username: 'mira',
            display_name: 'Mira Chen',
            bio: null,
            avatar_url: null,
            interest_tags: [],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      });
      expect(await screen.findByRole('heading', { name: 'No articles yet' })).toBeInTheDocument();

      // 2) ProfilePage with authoritative profile.avatar_url === null renders initials (not stale AuthContext avatarUrl)
      await act(async () => {
        await memberRouter.navigate('/profile');
      });
      expect(await screen.findByRole('heading', { name: 'Alperen KARA' })).toBeInTheDocument();
      const header = document.querySelector('.aic-profile-head') as HTMLElement;
      expect(header.querySelector('img')).toBeNull();
      expect(within(header).getByRole('img', { name: 'Alperen KARA avatar' })).toHaveTextContent(
        'AK',
      );

      // 3) EditProfilePage with authoritative profile.avatar_url === null also renders initials,
      //    and Cancel without changes exits directly without a Discard dialog.
      await act(async () => {
        await memberRouter.navigate('/profile/edit');
      });
      expect((await screen.findByRole('img', { name: 'Alperen KARA avatar' })).tagName).toBe(
        'SPAN',
      );

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(memberRouter.state.location.pathname).toBe('/profile');
        expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      });
    });
  });
});
