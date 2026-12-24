import { StudioProvider } from '@/components/studio/StudioProvider';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArticleIcon,
  BookmarkIcon,
  CommunityIcon,
  ExploreIcon,
  HomeIcon,
  IssueIcon,
  Logo,
  MenuIcon,
  PanelIcon,
  PlusIcon,
  ProfileIcon,
  ReviewIcon,
  BackIcon,
  SearchIcon,
  TagIcon,
} from '@/components/ui';
import { useAuth } from '@features/account';
import { TopbarSearch } from '@features/search';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { buildLoginRedirectUrl, isAuthRoutePath } from '@shared/utils/navigation';
import { ThemeSwitch } from '@/components/motion/ThemeSwitch';
import { AccountMenu } from './AccountMenu';

interface NavItem {
  label: string;
  to: string;
  end?: boolean;
  icon: ReactNode;
}

// One short list of destinations, like X's left column. Creating, settings and sign-out live
// in the "Post" button and the account menu, not as navigation items.
const NAV_ITEMS: NavItem[] = [
  { label: 'Home', to: '/', end: true, icon: <HomeIcon size={22} /> },
  { label: 'Explore', to: '/explore', icon: <ExploreIcon size={22} /> },
  { label: 'Articles', to: '/articles', icon: <ArticleIcon size={22} /> },
  { label: 'Issues', to: '/issues', icon: <IssueIcon size={22} /> },
  { label: 'Communities', to: '/communities', icon: <CommunityIcon size={22} /> },
  { label: 'Saved', to: '/saved', icon: <BookmarkIcon size={22} /> },
  { label: 'Profile', to: '/profile', icon: <ProfileIcon size={22} /> },
];

const ADMIN_ITEMS: NavItem[] = [
  { label: 'Review queue', to: '/admin/communities', icon: <ReviewIcon size={22} /> },
  { label: 'Taxonomy', to: '/admin/taxonomy', icon: <TagIcon size={22} /> },
];

// Phones get X's bottom tab bar for the main destinations.
const TAB_ITEMS: NavItem[] = [
  { label: 'Home', to: '/', end: true, icon: <HomeIcon size={24} /> },
  { label: 'Explore', to: '/explore', icon: <ExploreIcon size={24} /> },
  { label: 'Communities', to: '/communities', icon: <CommunityIcon size={24} /> },
  { label: 'Profile', to: '/profile', icon: <ProfileIcon size={24} /> },
];

const COLLAPSE_KEY = 'aic.nav.collapsed';
const DESKTOP_QUERY = '(min-width: 992px)';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function navClass({ isActive }: { isActive: boolean }) {
  return `aic-sidenav-link ${isActive ? 'is-active' : ''}`.trim();
}

/**
 * App shell (v5): top bar with the logo, search and the account menu; a left navigation
 * column that collapses to an icon rail on desktop (a drawer on smaller screens); and a
 * bottom tab bar on phones.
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
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  // Close the drawer on navigation.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen, closeMenu]);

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

  const toggleNavigation = () => {
    if (!isDesktop) {
      setMenuOpen((open) => !open);
      return;
    }
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // Private mode: the choice just isn't remembered.
      }
      return next;
    });
  };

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

  // On phones the search page turns the top bar into Back and a full-width search box.
  const isSearchPage = location.pathname === '/search';
  const isRail = isDesktop && collapsed;
  const isAdmin = isAuthenticated && user?.role === 'admin';

  // The rail hides the labels, so each control gets a tooltip on hover and keyboard focus.
  const railTip = (label: string) =>
    isRail ? (
      <span className="aic-sidenav-tip" aria-hidden="true">
        {label}
      </span>
    ) : null;

  const renderLink = (item: NavItem) => (
    <li key={item.to}>
      <NavLink to={item.to} end={item.end} onClick={closeMenu} className={navClass}>
        {item.icon}
        <span className="aic-sidenav-label">{item.label}</span>
        {railTip(item.label)}
      </NavLink>
    </li>
  );

  const shell = (
    <div className={`aic-app ${isRail ? 'is-nav-collapsed' : ''}`.trim()}>
      <a href="#aic-main" className="aic-skip-link">
        Skip to content
      </a>

      <header className={`aic-topbar ${isSearchPage ? 'is-search' : ''}`.trim()}>
        {isSearchPage ? (
          <button
            type="button"
            className="aic-topbar-icon aic-topbar-back"
            aria-label="Go back"
            onClick={() => (location.key === 'default' ? navigate('/') : navigate(-1))}
          >
            <BackIcon size={20} />
          </button>
        ) : null}
        <div className="aic-topbar-start">
          {isDesktop ? null : (
            <button
              type="button"
              className="aic-topbar-icon"
              aria-controls="aic-sidenav"
              aria-expanded={menuOpen}
              aria-label="Toggle navigation"
              onClick={toggleNavigation}
            >
              <MenuIcon />
            </button>
          )}
          <Link to="/" className="aic-brand" aria-label="AI Connect home" onClick={closeMenu}>
            <Logo size={34} />
          </Link>
        </div>

        <TopbarSearch className="aic-topbar-search" icon={<SearchIcon />} />

        <div className="aic-topbar-end">
          <ThemeSwitch />
          <Link to="/search" className="aic-topbar-icon aic-topbar-search-icon" aria-label="Search">
            <SearchIcon size={20} />
          </Link>
          {isAuthenticated && user ? (
            <AccountMenu
              user={user}
              isLoggingOut={isLoggingOut}
              onLogout={() => {
                void handleLogout();
              }}
            />
          ) : (
            <>
              <NavLink
                to="/login"
                className="btn btn-link btn-sm text-body text-decoration-none text-nowrap fw-semibold"
              >
                Log in
              </NavLink>
              <NavLink to="/register" className="btn btn-primary btn-sm px-3 text-nowrap">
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
          <div className="aic-sidenav-top">
            <ul className="aic-sidenav-list">{NAV_ITEMS.map(renderLink)}</ul>

            {isAuthenticated ? (
              <Link
                to="/posts/new"
                className="aic-sidenav-create"
                onClick={closeMenu}
                aria-label="Create a post"
              >
                <PlusIcon size={20} strokeWidth={2.5} />
                <span className="aic-sidenav-label">Post</span>
                {railTip('Create a post')}
              </Link>
            ) : null}

            {isAdmin ? (
              <div className="aic-sidenav-group">
                <p className="aic-sidenav-heading">Admin</p>
                <ul className="aic-sidenav-list">{ADMIN_ITEMS.map(renderLink)}</ul>
              </div>
            ) : null}
          </div>

          {isDesktop ? (
            <div className="aic-sidenav-footer">
              <button
                type="button"
                className="aic-topbar-icon aic-sidenav-collapse"
                aria-controls="aic-sidenav"
                aria-expanded={!collapsed}
                aria-label="Collapse navigation"
                onClick={toggleNavigation}
              >
                <PanelIcon />
                {railTip('Expand navigation')}
              </button>
            </div>
          ) : null}
        </nav>

        {isDesktop ? null : (
          <button
            type="button"
            className={`aic-sidenav-scrim ${menuOpen ? 'is-open' : ''}`.trim()}
            aria-label="Close navigation"
            aria-hidden={!menuOpen}
            tabIndex={menuOpen ? undefined : -1}
            onClick={closeMenu}
          />
        )}

        <main id="aic-main" className="aic-app-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      {isAuthenticated && !isDesktop ? (
        <>
          <nav className="aic-tabbar" aria-label="Quick">
            {TAB_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                aria-label={item.label}
                className={({ isActive }) => `aic-tab ${isActive ? 'is-active' : ''}`.trim()}
              >
                {item.icon}
              </NavLink>
            ))}
          </nav>
          {location.pathname !== '/posts/new' ? (
            <Link to="/posts/new" className="aic-fab" aria-label="Create">
              <PlusIcon size={24} strokeWidth={2.5} />
            </Link>
          ) : null}
        </>
      ) : null}
    </div>
  );
  return <StudioProvider userId={isAuthenticated ? user?.id : undefined}>{shell}</StudioProvider>;
}
