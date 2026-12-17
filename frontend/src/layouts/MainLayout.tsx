import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArticleIcon,
  Avatar,
  CommunityIcon,
  HomeIcon,
  IssueIcon,
  LogOutIcon,
  MenuIcon,
  PlusIcon,
  ProfileIcon,
  RecommendationIcon,
  ReviewIcon,
  SearchIcon,
  SettingsIcon,
  SparkleIcon,
  TagIcon,
} from '@/components/ui';
import { env } from '@/config/env';
import { useAuth } from '@features/account';
import { TopbarSearch } from '@features/search';
import { buildLoginRedirectUrl, isAuthRoutePath } from '@shared/utils/navigation';

interface NavItem {
  label: string;
  to: string;
  end?: boolean;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Home',
    to: '/',
    end: true,
    icon: <HomeIcon />,
  },
  { label: 'Articles', to: '/articles', icon: <ArticleIcon /> },
  {
    label: 'Issues',
    to: '/issues',
    icon: <IssueIcon />,
  },
  {
    label: 'Communities',
    to: '/communities',
    icon: <CommunityIcon />,
  },
  {
    label: 'Recommendations',
    to: '/recommendations',
    icon: <RecommendationIcon />,
  },
  {
    label: 'AI Assistant',
    to: '/posts/new',
    icon: <SparkleIcon size={20} />,
  },
  {
    label: 'My profile',
    to: '/profile',
    icon: <ProfileIcon />,
  },
];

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
            <MenuIcon />
          </button>
          <Link to="/" className="aic-brand" aria-label="aiconnect" onClick={closeMenu}>
            <span className="aic-brand-mark aic-brand-mark-round" aria-hidden="true">
              A
            </span>
            <span className="aic-brand-wordmark">aiconnect</span>
          </Link>
        </div>

        <TopbarSearch className="aic-topbar-search" icon={<SearchIcon />} />

        <div className="aic-topbar-end">
          <Link to="/search" className="aic-topbar-icon aic-topbar-search-icon" aria-label="Search">
            <SearchIcon />
          </Link>
          {isAuthenticated && user ? (
            <>
              <Link to="/posts/new" className="aic-topbar-create" aria-label="Create">
                <PlusIcon size={18} />
                <span className="aic-topbar-create-label">Create</span>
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
                  <ReviewIcon />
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
                  <TagIcon />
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
                  <SettingsIcon />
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
                  <LogOutIcon />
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
