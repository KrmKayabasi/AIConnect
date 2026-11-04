import { Link, useLocation } from 'react-router-dom';
import { EmptyState } from '@/components/ui';

export function NotFoundPage() {
  const location = useLocation();

  return (
    <section className="aic-reading-width mx-auto py-4">
      <EmptyState
        icon="404"
        title="Page not found"
        description={
          <>
            No screen matches <code>{location.pathname}</code> in AI Connect.
          </>
        }
        action={
          <Link to="/" className="btn btn-primary px-4">
            &larr; Back to Home feed
          </Link>
        }
      />
    </section>
  );
}
