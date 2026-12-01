import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { EmptyState, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { buildLoginRedirectUrl } from '@shared/utils/navigation';

export interface AdminRouteProps {
  children?: ReactNode;
}

/**
 * Route guard enforcing platform administrator access (`user.role === 'admin'`).
 * Backend endpoints still enforce 403 independently (FR-09).
 */
export function AdminRoute({ children }: AdminRouteProps) {
  const { user, isAuthenticated, isLoading, sessionExpired } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="py-5 d-flex justify-content-center" role="status" aria-live="polite">
        <LoadingSpinner size="md" label="Checking session..." showLabel />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    const loginTarget = buildLoginRedirectUrl(location, { sessionExpired });
    return (
      <Navigate
        to={loginTarget}
        state={{
          from: location,
          sessionExpired,
          reason: sessionExpired ? 'session_expired' : undefined,
        }}
        replace
      />
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="aic-page-main aic-page-narrow">
        <div className="aic-card">
          <EmptyState
            title="Access denied"
            description="Platform administrator access is required to manage topics and tags."
            action={
              <div className="d-flex flex-wrap justify-content-center gap-2">
                <Link to="/articles" className="btn btn-primary btn-sm">
                  Back to articles
                </Link>
                <Link to="/" className="btn aic-btn-surface btn-sm">
                  Home feed
                </Link>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : <Outlet />;
}
