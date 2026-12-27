import { LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { HomePage } from '@features/feed';

/** `/`: the feed. Members get Following and Latest; a signed-out visitor reads Latest (FR-88). */
export function HomeRoute() {
  const { isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="py-5 d-flex justify-content-center" role="status" aria-live="polite">
        <LoadingSpinner size="md" label="Checking session..." showLabel />
      </div>
    );
  }

  return <HomePage />;
}
