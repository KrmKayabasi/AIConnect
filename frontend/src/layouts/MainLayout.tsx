import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import { env } from '@/config/env';
import { useAuth } from '@features/account';
import { buildLoginRedirectUrl, isAuthRoutePath } from '@shared/utils/navigation';

interface NavItem {
  label: string;
  to: string;
  end?: boolean;
  icon: ReactNode;
}

function NavIcon({ d, children }: { d?: string; children?: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {d ? <path d={d} /> : children}
    </svg>
  );
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Home',
    to: '/',
    end: true,
    icon: <NavIcon d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  },
  { label: 'Articles', to: '/articles', icon: <NavIcon d="M5 3h10l4 4v14H5zM8 11h8M8 15h8" /> },
  {
    label: 'Issues',
    to: '/issues',
    icon: (
      <NavIcon>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      </NavIcon>
    ),
  },
  {
    label: 'Communities',
    to: '/communities',
    icon: (
      <NavIcon>
        <circle cx="9" cy="8" r="3.2" />
        <circle cx="17" cy="9" r="2.6" />
        <path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M15 14.2c3 0 6 1.6 6 4.8" />
      </NavIcon>
    ),
  },
  {
    label: 'Recommendations',
    to: '/recommendations',
    icon: <NavIcon d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" />,
  },
  {
    label: 'AI Assistant',
    to: '/ai-assistant',
    icon: <NavIcon d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
  },
  {
    label: 'My profile',
    to: '/profile',
    icon: (
      <NavIcon>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
      </NavIcon>
    ),
  },
];

function SearchIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M16.5 16.5L21 21" />
    </svg>
  );
}

/**
 * App shell (v4, Reddit-style): full-width top bar with search and Create, a left navigation
 * column (a drawer below 992px) and a light-gray canvas where pages place white cards.
 */
export function MainLayout() {
  const {
    user,
    isAuthenticated,
    sessionExpired,
    logout,
    consumeSessionExpiredRedirect,
    clearSessionExpired,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const closeMenu = () => setMenuOpen(false);

  // Close the drawer on navigation.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Redirect active users on public routes once when background token refresh fails.
  useEffect(() => {
    if (!sessionExpired || isAuthRoutePath(location.pathname)) {
      return;
    }
    if (consumeSessionExpiredRedirect()) {
      navigate(buildLoginRedirectUrl(location, { sessionExpired: true }), {
        replace: true,
        state: { from: location, sessionExpired: true, reason: 'session_expired' },
      });
    } else {
      clearSessionExpired();
    }
  }, [sessionExpired, location, navigate, consumeSessionExpiredRedirect, clearSessionExpired]);

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    closeMenu();
    setIsLoggingOut(true);
    try {
      await logout({
        onBeforeStateClear: () => {
          navigate('/login', { replace: true, state: { skipLeaveGuard: true } });
        },
      });
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="aic-app">
      <a href="#aic-main" className="aic-skip-link">
        Skip to content
      </a>

      <header className="aic-topbar">
        <div className="aic-topbar-start">
          <button
            type="button"
            className="aic-topbar-icon aic-menu-toggle"
            aria-controls="aic-sidenav"
            aria-expanded={menuOpen}
            aria-label="Toggle navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <Link to="/" className="aic-brand" aria-label="aiconnect" onClick={closeMenu}>
            <span className="aic-brand-mark aic-brand-mark-round" aria-hidden="true">
              A
            </span>
            <span className="aic-brand-wordmark">aiconnect</span>
          </Link>
        </div>

        <Link to="/search" className="aic-topbar-search" aria-label="Search">
          <SearchIcon />
          <span>Search posts, people, communities</span>
        </Link>

        <div className="aic-topbar-end">
          <Link to="/search" className="aic-topbar-icon aic-topbar-search-icon" aria-label="Search">
            <SearchIcon />
          </Link>
          {isAuthenticated && user ? (
            <>
              <Link to="/posts/new" className="aic-topbar-create">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M12 5v14M5 12h14"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
                <span>Create</span>
              </Link>
              <Link to="/notifications" className="aic-topbar-icon" aria-label="Notifications">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                >
                  <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />
                </svg>
              </Link>
              <Link
                to="/profile"
                className="d-inline-flex"
                title={`${user.displayName} (@${user.username})`}
                aria-label="Your profile"
              >
                <Avatar
                  name={user.displayName}
                  initials={user.initials}
                  src={user.avatarUrl}
                  size="sm"
                  tone="accent"
                  decorative
                />
              </Link>
            </>
          ) : (
            <>
              <NavLink
                to="/login"
                className="btn btn-link btn-sm text-body text-decoration-none fw-semibold"
              >
                Log in
              </NavLink>
              <NavLink to="/register" className="btn btn-primary btn-sm px-3">
                Sign up
              </NavLink>
            </>
          )}
        </div>
      </header>

      <div className="aic-app-body">
        <nav
          id="aic-sidenav"
          className={`aic-sidenav ${menuOpen ? 'is-open' : ''}`.trim()}
          aria-label="Main"
        >
          <ul className="aic-sidenav-list">
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    `aic-sidenav-link ${isActive ? 'is-active' : ''}`.trim()
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
            {isAuthenticated && user?.role === 'admin' && (
              <li>
                <NavLink
                  className={({ isActive }) =>
                    `aic-sidenav-link ${isActive ? 'is-active' : ''}`.trim()
                  }
                  onClick={closeMenu}
                  to="/admin/communities"
                >
                  <NavIcon>
                    <rect x="4" y="4" width="16" height="17" rx="2" />
                    <path d="m8 12 3 3 5-6" />
                  </NavIcon>
                  <span>Community review queue</span>
                </NavLink>
              </li>
            )}
            {isAuthenticated && user?.role === 'admin' ? (
              <li>
                <NavLink
                  to="/admin/taxonomy"
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    `aic-sidenav-link ${isActive ? 'is-active' : ''}`.trim()
                  }
                >
                  <NavIcon>
                    <path d="M4 7h7l8 8-6 6-8-8V7z" />
                    <circle cx="8" cy="11" r="1" fill="currentColor" />
                  </NavIcon>
                  <span>Taxonomy</span>
                </NavLink>
              </li>
            ) : null}
          </ul>

          <div className="aic-sidenav-footer">
            {isAuthenticated && user ? (
              <>
                <NavLink
                  to="/settings"
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    `aic-sidenav-link ${isActive ? 'is-active' : ''}`.trim()
                  }
                >
                  <NavIcon>
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h0a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v0a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
                  </NavIcon>
                  <span>Settings</span>
                </NavLink>
                <button
                  type="button"
                  className="aic-sidenav-link"
                  disabled={isLoggingOut}
                  aria-busy={isLoggingOut}
                  onClick={() => {
                    void handleLogout();
                  }}
                >
                  <NavIcon d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />
                  <span>Log out</span>
                </button>
              </>
            ) : null}
            <div className="aic-sidenav-meta">
              <span>AI Connect · BLG 411E</span>
              {env.isDev ? (
                <Link to="/style-guide" className="aic-sidenav-dev">
                  Dev: Style guide
                </Link>
              ) : null}
            </div>
          </div>
        </nav>

        {menuOpen ? (
          <button
            type="button"
            className="aic-sidenav-scrim"
            aria-label="Close navigation"
            onClick={closeMenu}
          />
        ) : null}

        <main id="aic-main" className="aic-app-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
