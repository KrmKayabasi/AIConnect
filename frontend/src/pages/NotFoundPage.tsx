import { Link, useLocation } from 'react-router-dom';

export function NotFoundPage() {
  const location = useLocation();

  return (
    <section className="aic-reading-width mx-auto py-5 text-center">
      <div className="card shadow-sm border-0">
        <div className="card-body p-5">
          <div className="display-5 fw-bold text-dark mb-2">404</div>
          <h1 className="h4 mb-2">Page not found</h1>
          <p className="text-secondary mb-4">
            No screen matches <code>{location.pathname}</code> in AI Connect.
          </p>
          <Link to="/" className="btn btn-dark px-4">
            &larr; Back to Home feed
          </Link>
        </div>
      </div>
    </section>
  );
}
