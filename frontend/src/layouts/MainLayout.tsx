import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import { env } from '@/config/env';
import { useAuth } from '@features/account';
import { buildLoginRedirectUrl, isAuthRoutePath } from '@shared/utils/navigation';

interface NavItem {
  label: string;
  to: string;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Home', to: '/', end: true },
  { label: 'Articles', to: '/articles' },
  { label: 'Issues', to: '/issues' },
  { label: 'Communities', to: '/communities' },
  { label: 'Search', to: '/search' },
  { label: 'Recommendations', to: '/recommendations' },
  { label: 'AI Assistant', to: '/ai-assistant' },
  { label: 'Notifications', to: '/notifications' },
  { label: 'My profile', to: '/profile' },
];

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
          navigate('/login', { replace: true });
        },
      });
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex flex-column">
      <header className="navbar navbar-expand-xxl bg-white border-bottom sticky-top py-2">
        <div className="container">
          <Link
            to="/"
            className="navbar-brand d-inline-flex align-items-center gap-2 fw-semibold text-dark me-2 text-decoration-none"
            onClick={closeMenu}
          >
            <span className="aic-brand-mark" aria-hidden="true">
              A
            </span>
            <span>AI Connect</span>
          </Link>

          <button
            type="button"
            className="navbar-toggler"
            aria-controls="aic-main-navbar"
            aria-expanded={menuOpen}
            aria-label="Toggle navigation"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span className="navbar-toggler-icon" />
          </button>

          <div
            id="aic-main-navbar"
            className={`collapse navbar-collapse ${menuOpen ? 'show' : ''}`}
          >
            <ul className="navbar-nav me-auto mb-2 mb-xxl-0">
              {NAV_ITEMS.map((item) => (
                <li key={item.to} className="nav-item">
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={closeMenu}
                    className={({ isActive }) =>
                      `nav-link aic-nav-link small px-2 text-nowrap text-decoration-none ${
                        isActive ? 'active' : 'text-secondary'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>

            <div className="d-flex flex-wrap align-items-center gap-2 pt-2 pt-xxl-0 flex-shrink-0">
              {isAuthenticated && user ? (
                <>
                  <NavLink
                    to="/settings"
                    onClick={closeMenu}
                    className="btn btn-link btn-sm text-secondary text-decoration-none px-2"
                  >
                    Settings
                  </NavLink>
                  <button
                    type="button"
                    className="btn btn-link btn-sm text-secondary text-decoration-none px-2"
                    disabled={isLoggingOut}
                    aria-busy={isLoggingOut}
                    onClick={() => {
                      void handleLogout();
                    }}
                  >
                    Log out
                  </button>
                  <Link
                    to="/profile"
                    onClick={closeMenu}
                    className="text-decoration-none d-inline-flex"
                    title={`${user.displayName} (@${user.username})`}
                    aria-label="My profile"
                  >
                    <Avatar
                      name={user.displayName}
                      initials={user.initials}
                      src={user.avatarUrl}
                      decorative
                    />
                  </Link>
                </>
              ) : (
                <>
                  <NavLink
                    to="/login"
                    onClick={closeMenu}
                    className="btn btn-link btn-sm text-dark text-decoration-none"
                  >
                    Log in
                  </NavLink>
                  <NavLink
                    to="/register"
                    onClick={closeMenu}
                    className="btn btn-primary btn-sm px-3"
                  >
                    Sign up
                  </NavLink>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="container flex-grow-1 py-4">
        <Outlet />
      </main>

      <footer className="bg-white border-top py-3 mt-auto">
        <div className="container d-flex flex-wrap justify-content-between align-items-center gap-2 small text-secondary">
          <span>AI Connect &middot; BLG 411E Software Engineering</span>
          <div className="d-flex align-items-center gap-2">
            {env.isDev ? (
              <Link
                to="/style-guide"
                className="badge bg-primary-subtle text-primary-emphasis text-decoration-none"
              >
                Dev: Style guide
              </Link>
            ) : null}
            <span>Design System (WBS-3.1a)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
