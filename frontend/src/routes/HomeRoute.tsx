import { Navigate } from 'react-router-dom';
import { LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { HomePage } from '@features/feed';

/**
 * `/`: the home feed for members. Every content API needs a session, so a signed-out visitor
 * goes to the welcome page instead of an empty feed (as X does).
 */
export function HomeRoute() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="py-5 d-flex justify-content-center" role="status" aria-live="polite">
        <LoadingSpinner size="md" label="Checking session..." showLabel />
      </div>
    );
  }

  return isAuthenticated ? <HomePage /> : <Navigate to="/welcome" replace />;
}
