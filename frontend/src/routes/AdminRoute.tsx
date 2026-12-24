import type { ReactNode } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { EmptyState } from '@/components/ui';
import { useAuth } from '@features/account';
import { ProtectedRoute } from './ProtectedRoute';

export interface AdminRouteProps {
  children?: ReactNode;
}

/**
 * Route guard enforcing platform administrator access (`user.role === 'admin'`); guests go to
 * sign-in first, as on every protected route.
 * Backend endpoints still enforce 403 independently (FR-09).
 */
export function AdminRoute({ children }: AdminRouteProps) {
  return (
    <ProtectedRoute>
      <AdminOnly>{children}</AdminOnly>
    </ProtectedRoute>
  );
}

function AdminOnly({ children }: AdminRouteProps) {
  const { user } = useAuth();

  if (user?.role !== 'admin') {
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
