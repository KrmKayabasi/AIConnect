import { Link, Outlet } from 'react-router-dom';

const HIGHLIGHTS = [
  'Thoughtful conversations',
  'People who share your interests',
  'AI assistance, on your terms',
];

export function AuthLayout() {
  return (
    <div className="min-vh-100 d-flex flex-column justify-content-center align-items-center p-3 p-md-4">
      <div className="aic-auth-shell card shadow-sm border-0 overflow-hidden">
        <div className="row g-0">
          <aside className="col-lg-5 d-none d-lg-flex flex-column justify-content-between p-4 p-xl-5 aic-auth-aside">
            <div>
              <Link
                to="/"
                className="d-inline-flex align-items-center gap-2 text-dark text-decoration-none fw-semibold mb-5"
              >
                <span className="aic-brand-mark" aria-hidden="true">
                  A
                </span>
                <span>AI Connect</span>
              </Link>

              <h2 className="h2 fw-semibold mb-3">A place for curious minds.</h2>
              <p className="text-secondary mb-4">
                Share ideas. Learn in public. Build your AI community.
              </p>

              <hr className="my-4" />

              <ol className="list-unstyled d-flex flex-column gap-3 mb-0">
                {HIGHLIGHTS.map((text, index) => (
                  <li key={text} className="d-flex align-items-center gap-3 small text-secondary">
                    <span className="badge rounded-2 bg-white text-dark border fw-semibold px-2 py-1">
                      {index + 1}
                    </span>
                    <span>{text}</span>
                  </li>
                ))}
              </ol>
            </div>

            <p className="small text-secondary mb-0 mt-5">Your next idea starts here.</p>
          </aside>

          <main className="col-12 col-lg-7 bg-white p-4 p-sm-5 d-flex flex-column justify-content-center">
            <div className="d-flex d-lg-none justify-content-between align-items-center mb-4">
              <Link
                to="/"
                className="d-inline-flex align-items-center gap-2 text-dark text-decoration-none fw-semibold"
              >
                <span className="aic-brand-mark" aria-hidden="true">
                  A
                </span>
                <span>AI Connect</span>
              </Link>
              <Link to="/" className="small text-secondary text-decoration-none">
                &larr; Home feed
              </Link>
            </div>

            <Outlet />

            <div className="mt-4 pt-3 border-top text-center d-none d-lg-block">
              <Link to="/" className="small text-secondary text-decoration-none">
                &larr; Return to Home feed
              </Link>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
