import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { buildLoginRedirectUrl } from '@shared/utils/navigation';

export interface ProtectedRouteProps {
  children?: ReactNode;
}

/**
 * Route guard that waits for startup silent session restoration before redirecting guests
 * to `/login?next=<path>` so page reloads stay authenticated when a refresh cookie exists.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, sessionExpired } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="py-5 d-flex justify-content-center" role="status" aria-live="polite">
        <LoadingSpinner size="md" label="Checking session..." showLabel />
      </div>
    );
  }

  if (!isAuthenticated) {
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

  return children ? <>{children}</> : <Outlet />;
}
