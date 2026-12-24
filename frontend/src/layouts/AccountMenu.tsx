import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, ExploreIcon, LogOutIcon, ProfileIcon, SettingsIcon } from '@/components/ui';
import type { AuthUser } from '@/types/account';
import { useDismiss } from '@shared/hooks/useDismiss';

export interface AccountMenuProps {
  user: AuthUser;
  isLoggingOut: boolean;
  onLogout: () => void;
}

/**
 * The avatar in the top bar opens the account menu (Reddit and X keep profile, settings and
 * sign-out together here instead of in the main navigation).
 */
export function AccountMenu({ user, isLoggingOut, onLogout }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);

  return (
    <div className="aic-account-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="aic-account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.initials}`}
        title={`${user.displayName} (@${user.username})`}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar
          name={user.displayName}
          initials={user.initials}
          src={user.avatarUrl}
          size="sm"
          tone="accent"
          decorative
        />
      </button>
      {open ? (
        <div className="aic-menu-list aic-account-list" role="menu">
          <div className="aic-account-head">
            <span className="aic-account-name">{user.displayName}</span>
            <span className="aic-account-handle">@{user.username}</span>
          </div>
          <Link role="menuitem" to="/profile" className="aic-menu-item" onClick={close}>
            <ProfileIcon size={18} />
            View profile
          </Link>
          <Link
            role="menuitem"
            to="/"
            state={{ homeTour: true }}
            className="aic-menu-item"
            onClick={close}
          >
            <ExploreIcon size={18} /> Welcome tour
          </Link>
          <Link role="menuitem" to="/settings" className="aic-menu-item" onClick={close}>
            <SettingsIcon size={18} />
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            className="aic-menu-item"
            disabled={isLoggingOut}
            aria-busy={isLoggingOut}
            onClick={() => {
              close();
              onLogout();
            }}
          >
            <LogOutIcon size={18} />
            Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}
