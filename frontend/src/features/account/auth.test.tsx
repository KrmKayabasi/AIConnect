import { StrictMode, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  useLocation,
} from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthLayout } from '@/layouts/AuthLayout';
import { MainLayout } from '@/layouts/MainLayout';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import type { UserResponse } from '@/types/account';
import { HomePage, PostComposerPage } from '@features/feed';
import { apiFetch, getAccessToken, setAccessToken } from '@shared/api/client';
import * as accountApi from './api/accountApi';
import { resetMockOwnProfile, updateMockOwnProfile } from './api/accountMocks';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { EditProfilePage } from './pages/EditProfilePage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { SettingsPage } from './pages/SettingsPage';

const SAMPLE_USER: UserResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

function getHeader(init: RequestInit | undefined, name: string): string | null {
  if (!init?.headers) {
    return null;
  }
  return new Headers(init.headers).get(name);
}

/** The layout loads the member's saved items, so it needs a query client. */
function WithQueries({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function TestAppShell({ initialEntries }: { initialEntries: string[] }) {
  return (
    <WithQueries>
      <AuthProvider>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route element={<MainLayout />}>
              <Route path="/" element={<HomeProbe />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route element={<ProtectedRoute />}>
                <Route
                  path="/settings"
                  element={<ProtectedProbe label="Protected settings page" />}
                />
                <Route
                  path="/profile"
                  element={<ProtectedProbe label="Protected profile page" />}
                />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </WithQueries>
  );
}

function HomeProbe() {
  const { user, isAuthenticated, accessToken } = useAuth();
  const location = useLocation();
  return (
    <div>
      <div>Home page probe</div>
      <div data-testid="location-display">{`${location.pathname}${location.search}`}</div>
      <div data-testid="auth-state">{isAuthenticated ? `auth:${user?.username}` : 'guest'}</div>
      <div data-testid="token-present">{accessToken ? 'yes' : 'no'}</div>
    </div>
  );
}

function ProtectedProbe({ label }: { label: string }) {
  const { user } = useAuth();
  const location = useLocation();
  return (
    <div>
      <h1>{label}</h1>
      <div data-testid="location-display">{`${location.pathname}${location.search}`}</div>
      <div data-testid="protected-user">@{user?.username}</div>
    </div>
  );
}

describe('Account Auth API wiring & error states (WBS-4.4b)', () => {
  beforeEach(() => {
    resetMockOwnProfile();
  });

  function renderRealLayoutRouter(initialEntries: string[], onSessionExpired?: () => void) {
    const router = createMemoryRouter(
      [
        {
          element: <AuthLayout />,
          children: [
            { path: '/login', element: <LoginPage /> },
            { path: '/register', element: <RegisterPage /> },
          ],
        },
        {
          element: <MainLayout />,
          children: [
            { path: '/', element: <HomeProbe /> },
            {
              element: <ProtectedRoute />,
              children: [
                { path: '/u/:username', element: <ProfilePage /> },
                { path: '/profile', element: <ProfilePage /> },
                { path: '/profile/edit', element: <EditProfilePage /> },
                { path: '/settings', element: <SettingsPage /> },
              ],
            },
          ],
        },
      ],
      { initialEntries },
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider onSessionExpired={onSessionExpired}>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>,
    );

    return router;
  }
  it('restores session on app start with silent POST /auth/refresh + GET /users/me without using web storage', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/auth/refresh')) {
        expect(init?.method).toBe('POST');
        expect(init?.credentials).toBe('include');
        expect(getHeader(init, 'Authorization')).toBeNull();
        return Promise.resolve(
          jsonResponse({
            access_token: 'boot-jwt-1',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }

      if (url.endsWith('/users/me')) {
        expect(init?.method).toBe('GET');
        expect(init?.credentials).toBe('include');
        expect(getHeader(init, 'Authorization')).toBe('Bearer boot-jwt-1');
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/settings']} />);

    expect(screen.getByText('Checking session...')).toBeInTheDocument();

    expect(
      await screen.findByRole('heading', { name: 'Protected settings page' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('protected-user')).toHaveTextContent('@alperen');
    expect(getAccessToken()).toBe('boot-jwt-1');
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('deduplicates startup refresh under React StrictMode double-invocation', async () => {
    let refreshCount = 0;
    let meCount = 0;

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        return Promise.resolve(
          jsonResponse({
            access_token: 'strictmode-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        meCount += 1;
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <StrictMode>
        <TestAppShell initialEntries={['/settings']} />
      </StrictMode>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Protected settings page' }),
    ).toBeInTheDocument();
    expect(refreshCount).toBe(1);
    expect(meCount).toBe(1);
  });

  it('redirects guests to /login?next=<path> and returns them after signing in without touching storage', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({ detail: 'No refresh cookie', code: 'token_invalid' }, 401),
        );
      }

      if (url.endsWith('/auth/login')) {
        expect(init?.method).toBe('POST');
        expect(init?.credentials).toBe('include');
        expect(getHeader(init, 'Authorization')).toBeNull();
        return Promise.resolve(
          jsonResponse({
            access_token: 'signed-in-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/settings?tab=security']} />);

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('/settings?tab=security')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
      target: { value: 'alperen' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(
      await screen.findByRole('heading', { name: 'Protected settings page' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location-display')).toHaveTextContent('/settings?tab=security');
    expect(getAccessToken()).toBe('signed-in-jwt');
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('ignores external or protocol-relative ?next targets after sign-in', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(jsonResponse({ detail: 'No session', code: 'token_invalid' }, 401));
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'login-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/login?next=https%3A%2F%2Fevil.example%2Fphish']} />);

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
      target: { value: 'alperen' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByText('Home page probe')).toBeInTheDocument();
    expect(screen.getByTestId('location-display')).toHaveTextContent('/');
  });

  it('maps a 409 duplicate username response to the username field and focuses it on RegisterPage', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(jsonResponse({ detail: 'No session', code: 'token_invalid' }, 401));
      }

      if (url.endsWith('/auth/register')) {
        expect(init?.method).toBe('POST');
        expect(init?.credentials).toBe('include');
        return Promise.resolve(
          jsonResponse(
            {
              detail: 'A user with this username already exists.',
              code: 'conflict',
              errors: [{ field: 'username', message: 'Username is already taken.' }],
              request_id: 'req-reg-409',
            },
            409,
          ),
        );
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/register']} />);

    const usernameInput = await screen.findByLabelText(/username/i);
    fireEvent.change(usernameInput, { target: { value: 'alperen' } });
    fireEvent.change(screen.getByLabelText(/e-mail/i), {
      target: { value: 'alperen@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText('Username is already taken.')).toBeInTheDocument();
    expect(usernameInput).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => {
      expect(usernameInput).toHaveFocus();
    });
  });

  it('maps a 409 conflict without an errors array onto the username field from detail', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(jsonResponse({ detail: 'No session', code: 'token_invalid' }, 401));
      }

      if (url.endsWith('/auth/register')) {
        return Promise.resolve(
          jsonResponse(
            {
              detail: 'Username is already registered.',
              code: 'conflict',
              errors: null,
              request_id: 'req-reg-409-detail',
            },
            409,
          ),
        );
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/register']} />);

    const usernameInput = await screen.findByLabelText(/username/i);
    fireEvent.change(usernameInput, { target: { value: 'alperen' } });
    fireEvent.change(screen.getByLabelText(/e-mail/i), {
      target: { value: 'alperen@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i, { selector: 'input' }), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password/i, { selector: 'input' }), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText('Username is already registered.')).toBeInTheDocument();
    expect(usernameInput).toHaveAttribute('aria-invalid', 'true');
  });

  it('moves focus to the first invalid field when client-side submit validation fails', async () => {
    render(<TestAppShell initialEntries={['/login']} />);

    const identifierInput = await screen.findByLabelText(/username or e-mail/i);
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await waitFor(() => {
      expect(identifierInput).toHaveFocus();
    });
  });

  it('shares a single /auth/refresh across parallel 401s and signs out with "Session expired" when refresh fails', async () => {
    let refreshCallCount = 0;

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const auth = getHeader(init, 'Authorization');

      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
        if (refreshCallCount === 1) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'initial-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        return Promise.resolve(
          jsonResponse(
            {
              detail: 'Refresh token revoked.',
              code: 'token_invalid',
              errors: null,
              request_id: 'req-ref-fail',
            },
            401,
          ),
        );
      }

      if (url.endsWith('/users/me') && auth === 'Bearer initial-jwt') {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }

      if (url.endsWith('/posts') || url.endsWith('/issues')) {
        return Promise.resolve(
          jsonResponse(
            {
              detail: 'Access token expired.',
              code: 'token_expired',
              errors: null,
              request_id: 'req-exp',
            },
            401,
          ),
        );
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/profile']} />);

    expect(
      await screen.findByRole('heading', { name: 'Protected profile page' }),
    ).toBeInTheDocument();
    expect(refreshCallCount).toBe(1);

    await act(async () => {
      await Promise.allSettled([apiFetch('/posts'), apiFetch('/issues')]);
    });

    // Startup refresh (1) + ONE shared refresh for both parallel 401s (2)
    expect(refreshCallCount).toBe(2);

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('Session expired')).toBeInTheDocument();
    expect(
      screen.getByText('Your session has expired. Please sign in again to continue.'),
    ).toBeInTheDocument();
    expect(getAccessToken()).toBeNull();
  });

  it('calls POST /auth/logout with credentials and clears state without showing Session expired', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    let logoutCalled = false;

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'active-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }

      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }

      if (url.endsWith('/auth/logout')) {
        logoutCalled = true;
        expect(init?.method).toBe('POST');
        expect(init?.credentials).toBe('include');
        expect(getHeader(init, 'Authorization')).toBe('Bearer active-jwt');
        return Promise.resolve(jsonResponse(null, 204));
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<TestAppShell initialEntries={['/']} />);

    window.localStorage['aic.search.recent'] = '["lora rank"]';
    fireEvent.click(await screen.findByRole('button', { name: /^Account menu\b/ }));
    const logoutButton = screen.getByRole('menuitem', { name: 'Log out' });
    fireEvent.click(logoutButton);

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(logoutCalled).toBe(true);
    expect(getAccessToken()).toBeNull();
    expect(screen.queryByText('Session expired')).not.toBeInTheDocument();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('aic.search.recent')).toBeNull();
  });

  it('does not trap users in a redirect loop on public routes after session expiration', async () => {
    let refreshCount = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        if (refreshCount === 1) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'boot-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        return Promise.resolve(
          jsonResponse({ detail: 'Refresh token revoked.', code: 'token_invalid' }, 401),
        );
      }

      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }

      if (url.endsWith('/posts')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Access token expired.', code: 'token_expired' }, 401),
        );
      }

      return Promise.resolve(jsonResponse({ status: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = renderRealLayoutRouter(['/']);

    expect(await screen.findByText('Home page probe')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('auth:alperen');
    });

    await act(async () => {
      await Promise.allSettled([apiFetch('/posts')]);
    });

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('Session expired')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');

    // Clicking "AI Connect home" in AuthLayout must navigate to `/` and remain there as a guest.
    fireEvent.click(screen.getByRole('link', { name: 'AI Connect home' }));

    expect(await screen.findByText('Home page probe')).toBeInTheDocument();
    expect(screen.getByTestId('auth-state')).toHaveTextContent('guest');
    expect(router.state.location.pathname).toBe('/');

    // Subsequent navigation to a protected route shows the normal prompt, not stale "Session expired".
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('/profile')).toBeInTheDocument();
    expect(screen.queryByText('Session expired')).not.toBeInTheDocument();
  });

  it('allows intentional Sign out, navbar Log out, and Delete account from ProtectedRoutes without ProtectedRoute overriding navigation', async () => {
    let logoutCalls = 0;
    const setupActiveSessionFetch = (options?: { logoutStatus?: number }) =>
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'active-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(SAMPLE_USER));
        }
        if (url.endsWith('/users/me/deletion') && init?.method === 'POST') {
          return Promise.resolve(jsonResponse(null, 204));
        }
        if (url.endsWith('/auth/logout')) {
          logoutCalls += 1;
          if (options?.logoutStatus === 401) {
            return Promise.resolve(
              jsonResponse({ detail: 'Session revoked.', code: 'token_invalid' }, 401),
            );
          }
          return Promise.resolve(jsonResponse(null, 204));
        }
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      });

    // 1) Sign out button on protected SettingsPage -> `/login` with NO `?next=%2Fsettings`
    vi.stubGlobal('fetch', setupActiveSessionFetch());
    const router1 = renderRealLayoutRouter(['/settings']);
    const settingsSignOut = await screen.findByRole('button', { name: 'Sign out' });
    fireEvent.click(settingsSignOut);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router1.state.location.pathname).toBe('/login');
    expect(router1.state.location.search).toBe('');
    expect(screen.queryByText(/please sign in to continue to/i)).not.toBeInTheDocument();

    // 2) Navbar Log out button while on protected SettingsPage -> `/login` with NO `?next=%2Fsettings`
    cleanup();
    setAccessToken(null);
    vi.stubGlobal('fetch', setupActiveSessionFetch());
    const router2 = renderRealLayoutRouter(['/settings']);
    fireEvent.click(await screen.findByRole('button', { name: /^Account menu\b/ }));
    const navLogout = screen.getByRole('menuitem', { name: 'Log out' });
    fireEvent.click(navLogout);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router2.state.location.pathname).toBe('/login');
    expect(router2.state.location.search).toBe('');

    // 3) Sign out button on protected ProfilePage -> `/login` with NO `?next=%2Fprofile`
    cleanup();
    setAccessToken(null);
    vi.stubGlobal('fetch', setupActiveSessionFetch());
    const router3 = renderRealLayoutRouter(['/profile']);
    const profileSignOut = await screen.findByRole('button', { name: 'Sign out' });
    fireEvent.click(profileSignOut);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router3.state.location.pathname).toBe('/login');
    expect(router3.state.location.search).toBe('');

    // 4) Delete account on protected SettingsPage -> `/login` with confirmation (and no /auth/logout call)
    cleanup();
    setAccessToken(null);
    logoutCalls = 0;
    const onSessionExpired = vi.fn();
    vi.stubGlobal('fetch', setupActiveSessionFetch({ logoutStatus: 401 }));
    const router4 = renderRealLayoutRouter(['/settings'], onSessionExpired);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete your account permanently?' });
    fireEvent.change(within(dialog).getByLabelText(/current password/i, { selector: 'input' }), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));

    expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
    expect(router4.state.location.pathname).toBe('/login');
    expect(router4.state.location.search).toBe('');
    // The message is not left in the history entry, where a reload would find it again.
    await waitFor(() => expect(router4.state.location.state).not.toHaveProperty('accountDeleted'));
    expect(screen.getByText('Your account was deleted.')).toBeInTheDocument();
    expect(logoutCalls).toBe(0);
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
  });

  it('prevents slow startup refresh or getMe from overwriting a completed login or reviving a logged-out session', async () => {
    // Part A: Slow startup /auth/refresh returning 401 after user logs in must NOT clear the new session.
    let resolveBootRefresh: ((res: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return new Promise<Response>((resolve) => {
            resolveBootRefresh = resolve;
          });
        }
        if (url.endsWith('/auth/login')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'fresh-login-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      }),
    );

    render(<TestAppShell initialEntries={['/login']} />);

    fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
      target: { value: 'alperen' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

    expect(await screen.findByText('Home page probe')).toBeInTheDocument();
    expect(screen.getByTestId('auth-state')).toHaveTextContent('auth:alperen');
    expect(getAccessToken()).toBe('fresh-login-jwt');

    await act(async () => {
      resolveBootRefresh?.(jsonResponse({ detail: 'No cookie', code: 'token_invalid' }, 401));
    });

    expect(screen.getByTestId('auth-state')).toHaveTextContent('auth:alperen');
    expect(getAccessToken()).toBe('fresh-login-jwt');

    // Part B: While startup /users/me is still in flight, Log out must not render prematurely,
    // and programmatic logout before /users/me finishes must not be revived when /users/me resolves 200.
    cleanup();
    setAccessToken(null);
    let resolveBootMe: ((res: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'boot-pending-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        if (url.endsWith('/users/me')) {
          return new Promise<Response>((resolve) => {
            resolveBootMe = resolve;
          });
        }
        if (url.endsWith('/auth/logout')) {
          return Promise.resolve(jsonResponse(null, 204));
        }
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      }),
    );

    function BootRaceProbe() {
      const { isAuthenticated, isLoading, logout } = useAuth();
      return (
        <div>
          <span data-testid="boot-status">
            {isLoading ? 'loading' : isAuthenticated ? 'auth' : 'guest'}
          </span>
          <button type="button" onClick={() => void logout()}>
            Force logout
          </button>
        </div>
      );
    }

    render(
      <WithQueries>
        <AuthProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route element={<MainLayout />}>
                <Route path="/" element={<BootRaceProbe />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </WithQueries>,
    );

    await waitFor(() => {
      expect(resolveBootMe).toBeDefined();
    });
    // Navbar must not display Log out before /users/me completes.
    expect(screen.queryByRole('button', { name: /^Account menu\b/ })).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Force logout' }));
    });
    await act(async () => {
      resolveBootMe?.(jsonResponse(SAMPLE_USER));
    });

    await waitFor(() => {
      expect(screen.getByTestId('boot-status')).toHaveTextContent('guest');
    });
    expect(getAccessToken()).toBeNull();
    expect(screen.queryByRole('button', { name: /^Account menu\b/ })).not.toBeInTheDocument();
  });

  it('deduplicates rapid Log out clicks and ignores startup getMe 401 without firing onSessionExpired', async () => {
    const onSessionExpired = vi.fn();
    let logoutCalls = 0;
    let resolveLogout: ((res: Response) => void) | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'boot-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(SAMPLE_USER));
        }
        if (url.endsWith('/auth/logout')) {
          logoutCalls += 1;
          return new Promise<Response>((resolve) => {
            resolveLogout = resolve;
          });
        }
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      }),
    );

    function RapidLogoutProbe() {
      const { logout } = useAuth();
      return (
        <button type="button" onClick={() => void logout()}>
          Rapid programmatic logout
        </button>
      );
    }

    render(
      <WithQueries>
        <AuthProvider onSessionExpired={onSessionExpired}>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route element={<MainLayout />}>
                <Route path="/" element={<RapidLogoutProbe />} />
                <Route path="/login" element={<LoginPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </WithQueries>,
    );

    await screen.findByRole('button', { name: /^Account menu\b/ });
    const rapidBtn = screen.getByRole('button', { name: 'Rapid programmatic logout' });
    fireEvent.click(rapidBtn);
    fireEvent.click(rapidBtn);

    expect(logoutCalls).toBe(1);
    await act(async () => {
      resolveLogout?.(jsonResponse(null, 204));
    });
    expect(onSessionExpired).not.toHaveBeenCalled();

    // Startup getMe 401 must not trigger onSessionExpired or show "Session expired".
    cleanup();
    setAccessToken(null);
    const bootMe401ExpiredSpy = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'stale-boot-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: SAMPLE_USER,
            }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(
            jsonResponse({ detail: 'Token invalid.', code: 'token_invalid' }, 401),
          );
        }
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      }),
    );

    renderRealLayoutRouter(['/profile'], bootMe401ExpiredSpy);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(bootMe401ExpiredSpy).not.toHaveBeenCalled();
    expect(screen.queryByText('Session expired')).not.toBeInTheDocument();
  });

  it('falls back to location.state.from when ?next= is empty and sends guests from member profiles to sign in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({ detail: 'No session', code: 'token_invalid' }, 401),
          );
        }
        if (url.endsWith('/auth/login')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'next-fallback-jwt',
              token_type: 'bearer',
              expires_in: 900,
              user: {
                ...SAMPLE_USER,
                username: 'kerem',
                display_name: 'Kerem Kayabas',
                avatar_url: 'https://cdn.example.com/kerem.png',
              },
            }),
          );
        }
        if (url.endsWith('/users/by-username/kerem')) {
          return Promise.resolve(
            jsonResponse({
              id: SAMPLE_USER.id,
              username: 'kerem',
              display_name: 'Kerem Kayabas',
              bio: 'Building search.',
              avatar_url: 'https://cdn.example.com/kerem.png',
              interest_tags: [],
              follower_count: 0,
              following_count: 0,
              followed_by_me: false,
            }),
          );
        }
        if (url.endsWith('/tags')) {
          return Promise.resolve(jsonResponse({ items: [] }));
        }
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      }),
    );

    // 1) Guests visiting /u/alperen are asked to sign in: member profiles need a session, and
    //    they never see Edit profile, Settings or Sign out.
    const guestRouter = renderRealLayoutRouter(['/u/alperen']);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(guestRouter.state.location.pathname).toBe('/login');
    expect(screen.queryByRole('link', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();

    // 2) ?next= empty falls back to location.state.from on LoginPage, and EditProfilePage renders real displayName/avatarUrl.
    cleanup();
    setAccessToken(null);
    const stateRouter = createMemoryRouter(
      [
        { path: '/login', element: <LoginPage /> },
        {
          element: <MainLayout />,
          children: [
            { path: '/profile/edit', element: <EditProfilePage /> },
            { path: '/settings', element: <SettingsPage /> },
          ],
        },
      ],
      {
        initialEntries: [
          {
            pathname: '/login',
            search: '?next=',
            state: { from: { pathname: '/profile/edit', search: '' } },
          },
        ],
      },
    );

    const stateQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={stateQueryClient}>
        <AuthProvider>
          <RouterProvider router={stateRouter} />
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.change(await screen.findByLabelText(/username or e-mail/i), {
      target: { value: 'kerem' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

    const displayNameInput = (await screen.findByLabelText(/display name/i)) as HTMLInputElement;
    expect(stateRouter.state.location.pathname).toBe('/profile/edit');
    expect(displayNameInput.value).toBe('Kerem Kayabas');
    expect(screen.getByRole('img', { name: 'Kerem Kayabas avatar' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/kerem.png',
    );
    expect(
      screen.queryByRole('group', { name: 'Edit profile mock state preview' }),
    ).not.toBeInTheDocument();
  });

  it('clears sessionExpired once LoginPage latches it so navigating straight to a protected route does not re-emit reason=session-expired', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Refresh token missing.', code: 'token_invalid' }, 401),
        );
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-active',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      if (url.endsWith('/protected-action')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Access token expired.', code: 'token_expired' }, 401),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSessionExpired = vi.fn();
    const router = renderRealLayoutRouter(['/login'], onSessionExpired);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
      target: { value: 'alperen' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'CorrectPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('auth:alperen');
    });

    // Mid-session refresh failure triggers sessionExpired -> redirects to /login?reason=session-expired.
    await expect(apiFetch('/protected-action')).rejects.toMatchObject({ status: 401 });

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1);
      expect(router.state.location.pathname).toBe('/login');
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your session has expired. Please sign in again to continue.',
      );
    });

    // Directly navigate to a protected route (/settings) without visiting '/' first:
    // ProtectedRoute must redirect to /login?next=%2Fsettings WITHOUT reason=session-expired.
    await act(async () => {
      await router.navigate('/settings');
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
      expect(router.state.location.search).toBe('?next=%2Fsettings');
      expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
      expect(screen.getByText('/settings')).toBeInTheDocument();
      expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument();
    });
  });

  it('displays and recovers from a 429 Retry-After header countdown on LoginPage', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Refresh token missing.', code: 'token_invalid' }, 401),
        );
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse(
            {
              detail: 'Too many login attempts.',
              code: 'rate_limited',
              errors: null,
              request_id: 'req-429-login',
            },
            429,
            { 'Retry-After': '180' },
          ),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderRealLayoutRouter(['/login']);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeInTheDocument();
    });

    vi.useFakeTimers();
    try {
      fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
        target: { value: 'alperen' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'WrongPass123!' },
      });

      await act(async () => {
        fireEvent.submit(
          screen.getByRole('button', { name: /^log in$/i }).closest('form') as HTMLFormElement,
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByRole('alert')).toHaveTextContent('Please try again in 3 minutes.');
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeDisabled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(180_000);
      });

      expect(screen.getByRole('button', { name: /^log in$/i })).toBeEnabled();
      expect(screen.queryByText(/please try again in 3 minutes/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the user signed in without session-expired redirect when mid-session /auth/refresh fails with 503', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse(
            { detail: 'Auth backend temporarily unavailable.', code: 'service_unavailable' },
            503,
          ),
        );
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-keep-alive',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/protected-503')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Access token expired.', code: 'token_expired' }, 401),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSessionExpired = vi.fn();
    const router = renderRealLayoutRouter(['/login'], onSessionExpired);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^log in$/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
      target: { value: 'alperen' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'CorrectPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('auth:alperen');
    });

    await act(async () => {
      await router.navigate('/profile');
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/profile');
      expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
    });

    await expect(apiFetch('/protected-503')).rejects.toMatchObject({
      status: 503,
      code: 'service_unavailable',
    });

    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/profile');
    expect(getAccessToken()).toBe('jwt-keep-alive');
    expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument();
  });

  it('prevents slow logout() from wiping a newer login(), clears departing session if login() fails during slow logout, and clears bootstrap token if login() fails mid-bootstrap', async () => {
    // Part 1: Slow logout followed by a successful login must keep the new session and not bounce to /login.
    let resolveLogout1: ((value: Response) => void) | undefined;
    const secondUser: UserResponse = {
      id: 'c8824d3f-2fd5-465c-a6bb-3af8183440d2',
      username: 'kerem',
      email: 'kerem@example.com',
      display_name: 'Kerem Kayabas',
      role: 'admin',
      avatar_url: null,
    };

    const fetchMock1 = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'session-1-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      if (url.endsWith('/auth/logout')) {
        return new Promise<Response>((resolve) => {
          resolveLogout1 = resolve;
        });
      }
      if (url.endsWith('/auth/login')) {
        expect(getHeader(init, 'Authorization')).toBeNull();
        return Promise.resolve(
          jsonResponse({
            access_token: 'session-2-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: secondUser,
          }),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock1);

    function RaceProbe() {
      const { login, logout, user, isAuthenticated } = useAuth();
      return (
        <div>
          <div data-testid="race-user">{isAuthenticated ? user?.username : 'guest'}</div>
          <button type="button" onClick={() => void logout({ onBeforeStateClear: () => {} })}>
            Start slow logout
          </button>
          <button
            type="button"
            onClick={() => {
              void login({ identifier: 'kerem', password: 'Password123!' }).catch(() => {});
            }}
          >
            Trigger login
          </button>
        </div>
      );
    }

    const router1 = createMemoryRouter(
      [
        {
          element: <AuthLayout />,
          children: [{ path: '/login', element: <LoginPage /> }],
        },
        {
          element: <MainLayout />,
          children: [
            { path: '/', element: <RaceProbe /> },
            {
              element: <ProtectedRoute />,
              children: [{ path: '/settings', element: <SettingsPage /> }],
            },
          ],
        },
      ],
      { initialEntries: ['/settings'] },
    );

    render(
      <WithQueries>
        <AuthProvider>
          <RouterProvider router={router1} />
        </AuthProvider>
      </WithQueries>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^sign out$/i })).toBeInTheDocument();
    });

    // Start slow logout from SettingsPage (navigates to /login upon completion).
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }));
    await waitFor(() => {
      expect(resolveLogout1).toBeTypeOf('function');
    });

    // User immediately logs back in via AuthContext while old /auth/logout is still pending.
    await act(async () => {
      await router1.navigate('/');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Trigger login' }));

    await waitFor(() => {
      expect(screen.getByTestId('race-user')).toHaveTextContent('kerem');
      expect(getAccessToken()).toBe('session-2-jwt');
    });

    // Now the stale /auth/logout settles: it must NOT overwrite kerem's session or bounce to /login.
    resolveLogout1?.(jsonResponse(null, 204));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('race-user')).toHaveTextContent('kerem');
    expect(getAccessToken()).toBe('session-2-jwt');
    expect(router1.state.location.pathname).toBe('/');

    cleanup();

    // Part 2: If login() fails while slow logout is in flight, departing session must be cleared immediately.
    let resolveLogout2: ((value: Response) => void) | undefined;
    const fetchMock2 = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'departing-jwt',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      if (url.endsWith('/auth/logout')) {
        return new Promise<Response>((resolve) => {
          resolveLogout2 = resolve;
        });
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Invalid credentials.', code: 'invalid_credentials' }, 401),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock2);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/']}>
          <RaceProbe />
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('race-user')).toHaveTextContent('alperen');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Start slow logout' }));
    await waitFor(() => {
      expect(resolveLogout2).toBeTypeOf('function');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Trigger login' }));

    await waitFor(() => {
      expect(screen.getByTestId('race-user')).toHaveTextContent('guest');
      expect(getAccessToken()).toBeNull();
    });

    resolveLogout2?.(jsonResponse(null, 204));
    await act(async () => {
      await Promise.resolve();
    });

    cleanup();

    // Part 3: If login() fails during bootstrap after /auth/refresh succeeded but before /users/me resolved,
    // client.ts accessToken must be cleared so 'boot-jwt' is not orphaned.
    let resolveBootMe: ((value: Response) => void) | undefined;
    const fetchMock3 = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'boot-jwt-orphaned',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return new Promise<Response>((resolve) => {
          resolveBootMe = resolve;
        });
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          jsonResponse({ detail: 'Invalid credentials.', code: 'invalid_credentials' }, 401),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock3);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(resolveBootMe).toBeTypeOf('function');
    });

    fireEvent.change(screen.getByLabelText(/username or e-mail/i), {
      target: { value: 'alperen' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'WrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid username/e-mail or password.');
    });
    expect(getAccessToken()).toBeNull();

    resolveBootMe?.(jsonResponse(SAMPLE_USER));
    await act(async () => {
      await Promise.resolve();
    });
    expect(getAccessToken()).toBeNull();
  });

  it('guards rapid Delete account double-submits, disables Delete account while signing out, and keeps user signed in on 403 wrong password', async () => {
    let resolveDeletion: ((value: Response) => void) | undefined;
    let deletionCalls = 0;

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-delete-race',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      if (url.endsWith('/users/me/deletion') && init?.method === 'POST') {
        deletionCalls += 1;
        const parsed = JSON.parse(String(init.body)) as { password: string };
        if (parsed.password === 'WrongPass123!') {
          return Promise.resolve(
            jsonResponse({ detail: 'Invalid password.', code: 'invalid_credentials' }, 403),
          );
        }
        return new Promise<Response>((resolve) => {
          resolveDeletion = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1) Wrong password keeps dialog open and user signed in; double-click on Delete sends once; success lands at /login.
    const router1 = renderRealLayoutRouter(['/settings']);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /delete account/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /delete account/i }));
    const dialog = screen.getByRole('dialog');
    const pwInput = within(dialog).getByLabelText(/current password/i, { selector: 'input' });

    fireEvent.change(pwInput, { target: { value: 'WrongPass123!' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /delete account/i }));

    expect(await within(dialog).findByText('Invalid password.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(getAccessToken()).toBe('jwt-delete-race');
    expect(router1.state.location.pathname).toBe('/settings');

    fireEvent.change(pwInput, { target: { value: 'CorrectPass123!' } });
    const confirmDeleteBtn = within(dialog).getByRole('button', { name: /delete account/i });
    fireEvent.click(confirmDeleteBtn);
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(resolveDeletion).toBeTypeOf('function');
    });
    expect(deletionCalls).toBe(2);

    resolveDeletion?.(jsonResponse(null, 204));
    await waitFor(() => {
      expect(router1.state.location.pathname).toBe('/login');
      expect(screen.getByRole('status')).toHaveTextContent('Your account was deleted.');
    });
    expect(getAccessToken()).toBeNull();

    cleanup();

    // 2) Clicking Sign out on SettingsPage must also disable Delete account while logout is pending.
    let resolveSignOut: ((value: Response) => void) | undefined;
    const fetchMock2 = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-signout-disable',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      if (url.endsWith('/auth/logout')) {
        return new Promise<Response>((resolve) => {
          resolveSignOut = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock2);

    const router2 = renderRealLayoutRouter(['/settings']);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^sign out$/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^sign out$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /delete account/i })).toBeDisabled();
    });

    resolveSignOut?.(jsonResponse(null, 204));
    await waitFor(() => {
      expect(router2.state.location.pathname).toBe('/login');
      expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    });
  });

  it('does not leak mock avatar_url when user.avatarUrl is null and renders real avatarUrl across HomePage, PostComposerPage, and SettingsPage', async () => {
    updateMockOwnProfile({
      display_name: 'Mock Display',
      bio: 'Mock bio',
      interests: ['NLP'],
      avatar_url: 'https://cdn.example.com/stale-mock.png',
    });

    const fetchMockNull = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-null-avatar',
            token_type: 'bearer',
            expires_in: 900,
            user: SAMPLE_USER,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(SAMPLE_USER));
      }
      if (url.endsWith('/users/by-username/alperen')) {
        return Promise.resolve(
          jsonResponse({
            id: SAMPLE_USER.id,
            username: SAMPLE_USER.username,
            display_name: SAMPLE_USER.display_name,
            bio: null,
            avatar_url: null,
            interest_tags: [],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      }
      if (url.includes(`/users/${SAMPLE_USER.id}/posts`)) {
        return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
      }
      if (url.endsWith('/tags')) {
        return Promise.resolve(jsonResponse({ items: [] }));
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMockNull);

    const router1 = renderRealLayoutRouter(['/profile']);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Alperen KARA' })).toBeInTheDocument();
    });
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('SPAN');

    await act(async () => {
      await router1.navigate('/settings');
    });
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Account settings' })).toBeInTheDocument();
    });
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('SPAN');

    await act(async () => {
      await router1.navigate('/profile/edit');
    });
    await waitFor(() => {
      expect(screen.getByLabelText(/display name/i)).toHaveValue('Alperen KARA');
    });
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Alperen KARA avatar' }).tagName).toBe('SPAN');

    cleanup();

    const avatarUser: UserResponse = {
      id: 'c8824d3f-2fd5-465c-a6bb-3af8183440d2',
      username: 'kerem',
      email: 'kerem@example.com',
      display_name: 'Kerem Kayabas',
      role: 'admin',
      avatar_url: 'https://cdn.example.com/kerem.png',
    };
    const fetchMockAvatar = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-with-avatar',
            token_type: 'bearer',
            expires_in: 900,
            user: avatarUser,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(avatarUser));
      }
      if (url.endsWith('/health')) {
        return Promise.resolve(jsonResponse({ status: 'ok' }));
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMockAvatar);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const router2 = createMemoryRouter(
      [
        {
          element: <MainLayout />,
          children: [
            { path: '/', element: <HomePage /> },
            {
              element: <ProtectedRoute />,
              children: [
                { path: '/posts/new', element: <PostComposerPage /> },
                { path: '/settings', element: <SettingsPage /> },
              ],
            },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router2} />
        </AuthProvider>
      </QueryClientProvider>,
    );

    const mainImageSources = () =>
      Array.from(screen.getByRole('main').querySelectorAll('img')).map((img) =>
        img.getAttribute('src'),
      );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /create a post/i })).toBeInTheDocument();
      expect(mainImageSources()).toEqual(['https://cdn.example.com/kerem.png']);
    });

    await act(async () => {
      await router2.navigate('/posts/new');
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'New post' })).toBeInTheDocument();
      expect(mainImageSources()).toEqual(['https://cdn.example.com/kerem.png']);
    });

    await act(async () => {
      await router2.navigate('/settings');
    });
    await waitFor(() => {
      expect(
        within(screen.getByRole('main')).getByRole('img', { name: 'Kerem Kayabas avatar' }),
      ).toHaveAttribute('src', 'https://cdn.example.com/kerem.png');
    });
  });

  it('refreshes AuthContext user via GET /users/me after saving profile so navbar shows the new display name and avatar', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    let currentServerUser: UserResponse = { ...SAMPLE_USER };

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-profile-refresh',
            token_type: 'bearer',
            expires_in: 900,
            user: currentServerUser,
          }),
        );
      }
      if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse(currentServerUser));
      }
      if (url.endsWith('/users/by-username/alperen')) {
        return Promise.resolve(
          jsonResponse({
            id: currentServerUser.id,
            username: currentServerUser.username,
            display_name: currentServerUser.display_name,
            bio: null,
            avatar_url: currentServerUser.avatar_url,
            interest_tags: [],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      }
      if (url.endsWith('/tags')) {
        return Promise.resolve(
          jsonResponse({
            items: [{ id: 't-llm', name: 'llm', slug: 'llm' }],
          }),
        );
      }
      if (url.endsWith('/users/me') && init?.method === 'PATCH') {
        currentServerUser = {
          ...currentServerUser,
          display_name: 'Alperen K. Updated',
          avatar_url: 'https://cdn.example.com/refreshed.webp',
        };
        return Promise.resolve(
          jsonResponse({
            id: currentServerUser.id,
            username: currentServerUser.username,
            display_name: currentServerUser.display_name,
            bio: 'Updated bio',
            avatar_url: currentServerUser.avatar_url,
            interest_tags: [{ id: 't-llm', name: 'llm', slug: 'llm' }],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      }
      if (url.includes(`/users/${SAMPLE_USER.id}/posts`)) {
        return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = renderRealLayoutRouter(['/profile/edit']);
    const displayNameInput = await screen.findByLabelText(/display name/i);
    fireEvent.change(displayNameInput, { target: { value: 'Alperen K. Updated' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/profile');
      expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
    });

    const navProfileLink = screen.getByRole('button', { name: /^Account menu\b/ });
    expect(navProfileLink).toHaveAttribute('title', 'Alperen K. Updated (@alperen)');
    expect(navProfileLink.querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example.com/refreshed.webp',
    );
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('refreshes AuthContext navbar avatar after Save with uploadAvatar and removeAvatar, and keeps old navbar avatar on failed upload', async () => {
    let currentServerUser: UserResponse = {
      ...SAMPLE_USER,
      avatar_url: 'https://cdn.example.com/initial.webp',
    };

    const uploadSpy = vi
      .spyOn(accountApi, 'uploadAvatar')
      .mockRejectedValueOnce({
        status: 422,
        code: 'validation_error',
        detail: 'Validation failed.',
        errors: [{ field: 'file', message: 'Corrupt image file.' }],
      })
      .mockImplementationOnce(async () => {
        currentServerUser = {
          ...currentServerUser,
          avatar_url: 'https://cdn.example.com/uploaded.webp',
        };
        return { avatar_url: 'https://cdn.example.com/uploaded.webp' };
      });

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-avatar-nav',
            token_type: 'bearer',
            expires_in: 900,
            user: currentServerUser,
          }),
        );
      }
      if (url.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse(currentServerUser));
      }
      if (url.endsWith('/users/me') && init?.method === 'PATCH') {
        return Promise.resolve(
          jsonResponse({
            id: currentServerUser.id,
            username: currentServerUser.username,
            display_name: currentServerUser.display_name,
            bio: null,
            avatar_url: currentServerUser.avatar_url,
            interest_tags: [],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      }
      if (url.endsWith('/users/by-username/alperen')) {
        return Promise.resolve(
          jsonResponse({
            id: currentServerUser.id,
            username: currentServerUser.username,
            display_name: currentServerUser.display_name,
            bio: null,
            avatar_url: currentServerUser.avatar_url,
            interest_tags: [],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      }
      if (url.endsWith('/tags')) {
        return Promise.resolve(jsonResponse({ items: [] }));
      }
      if (url.endsWith('/users/me/avatar') && init?.method === 'DELETE') {
        currentServerUser = { ...currentServerUser, avatar_url: null };
        return Promise.resolve(jsonResponse(null, 204));
      }
      if (url.includes(`/users/${currentServerUser.id}/posts`)) {
        return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = renderRealLayoutRouter(['/profile/edit']);
    const fileInput = (await screen.findByLabelText(/profile photo/i)) as HTMLInputElement;
    const navProfileLink = screen.getByRole('button', { name: /^Account menu\b/ });
    expect(navProfileLink.querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example.com/initial.webp',
    );

    const pngFile = new File(['pngbytes'], 'photo.png', { type: 'image/png' });

    // 1) Picking file shows preview locally without uploading or changing navbar yet; Save with failed upload keeps old avatar in both form and navbar
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    expect(uploadSpy).not.toHaveBeenCalled();
    expect(navProfileLink.querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example.com/initial.webp',
    );

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Corrupt image file.')).toBeInTheDocument();
    expect(navProfileLink.querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example.com/initial.webp',
    );

    // 2) Successful upload on Save refreshes navbar avatar via AuthContext; a pasted photo is
    // picked like a chosen one.
    fireEvent.paste(document.body, {
      clipboardData: { files: [pngFile], types: ['Files'], getData: () => '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/profile');
      expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      expect(navProfileLink.querySelector('img')).toHaveAttribute(
        'src',
        'https://cdn.example.com/uploaded.webp',
      );
    });
    expect(uploadSpy).toHaveBeenCalledTimes(2);

    // 3) Removing avatar and clicking Save clears navbar image back to initials fallback
    fireEvent.click(screen.getByRole('link', { name: 'Edit profile' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove photo' }));
    expect(navProfileLink.querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example.com/uploaded.webp',
    );

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/profile');
      expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
      expect(navProfileLink.querySelector('img')).toBeNull();
      expect(navProfileLink).toHaveTextContent('AK');
      expect(navProfileLink).toHaveAccessibleName('Account menu for AK');
    });
  });

  it('allows MainLayout Log out from a dirty EditProfilePage cleanly to /login and clears cached profiles', async () => {
    let currentUser: UserResponse = { ...SAMPLE_USER };

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-logout-dirty',
            token_type: 'bearer',
            expires_in: 900,
            user: currentUser,
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse(currentUser));
      }
      if (url.endsWith('/users/by-username/alperen')) {
        return Promise.resolve(
          jsonResponse({
            id: currentUser.id,
            username: currentUser.username,
            display_name: currentUser.display_name,
            bio: null,
            avatar_url: null,
            interest_tags: [],
            follower_count: 0,
            following_count: 0,
            followed_by_me: false,
          }),
        );
      }
      if (url.endsWith('/tags')) {
        return Promise.resolve(jsonResponse({ items: [] }));
      }
      if (url.endsWith('/auth/logout') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse(null, 204));
      }
      if (url.endsWith('/auth/login') && init?.method === 'POST') {
        currentUser = {
          ...SAMPLE_USER,
          id: 'u-second',
          username: 'kerem',
          display_name: 'Kerem Kayabas',
          email: 'kerem@example.com',
        };
        return Promise.resolve(
          jsonResponse({
            access_token: 'jwt-kerem',
            token_type: 'bearer',
            expires_in: 900,
            user: currentUser,
          }),
        );
      }
      return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = renderRealLayoutRouter(['/profile/edit']);
    const displayNameField = await screen.findByLabelText(/display name/i);
    fireEvent.change(displayNameField, { target: { value: 'Dirty Name' } });

    fireEvent.click(screen.getByRole('button', { name: /^Account menu\b/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
