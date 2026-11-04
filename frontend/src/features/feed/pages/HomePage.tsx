import { useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Avatar, ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { ApiError, API_BASE_URL } from '@shared/api/client';
import { useHealth } from '@shared/hooks/useHealth';
import { normalizeProfilePath } from '@shared/utils/validators';

export function HomePage() {
  const { user, accessToken, isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const { data: healthData, error: healthError, isFetching, refetch } = useHealth();

  const [profileLinkInput, setProfileLinkInput] = useState('/u/mira');
  const [profileLinkError, setProfileLinkError] = useState<string | null>(null);

  const handleOpenProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const resolvedPath = normalizeProfilePath(profileLinkInput);
    if (!resolvedPath) {
      setProfileLinkError('Enter a valid local profile route such as /u/mira.');
      return;
    }
    setProfileLinkError(null);
    navigate(resolvedPath);
  };

  return (
    <div className="row g-4">
      <aside className="col-12 col-lg-3">
        <div className="card shadow-sm border-0 mb-3">
          <div className="card-body p-3">
            {isAuthenticated && user ? (
              <div className="d-flex align-items-center gap-2 mb-3">
                <Avatar name={user.displayName} initials={user.initials} />
                <div className="overflow-hidden">
                  <div className="fw-semibold small text-truncate">{user.displayName}</div>
                  <div className="text-secondary small text-truncate">@{user.username}</div>
                </div>
              </div>
            ) : (
              <div className="mb-3">
                <div className="fw-semibold small mb-1">Guest visitor</div>
                <p className="text-secondary small mb-2">
                  Sign in with the skeleton stub to test protected routes and Bearer token headers.
                </p>
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm w-100"
                  onClick={() => login()}
                >
                  Enable stub session
                </button>
              </div>
            )}

            <nav className="nav nav-pills flex-column gap-1 mb-3" aria-label="Feed shortcuts">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `nav-link py-2 px-3 small text-decoration-none ${
                    isActive ? 'bg-secondary-subtle text-dark fw-semibold' : 'text-secondary'
                  }`
                }
              >
                Home feed
              </NavLink>
              <NavLink
                to="/profile"
                className={({ isActive }) =>
                  `nav-link py-2 px-3 small text-decoration-none ${
                    isActive ? 'bg-secondary-subtle text-dark fw-semibold' : 'text-secondary'
                  }`
                }
              >
                My profile
              </NavLink>
            </nav>

            <hr className="my-3" />

            <form onSubmit={handleOpenProfile} noValidate>
              <div
                className="text-uppercase text-secondary fw-semibold mb-1"
                style={{ fontSize: '0.7rem' }}
              >
                Have a profile link?
              </div>
              <p className="text-secondary small mb-2">Visit someone you know.</p>
              <FormField
                label="Profile link"
                hideLabel
                controlSize="sm"
                value={profileLinkInput}
                onChange={(e) => setProfileLinkInput(e.target.value)}
                placeholder="/u/mira"
                error={profileLinkError}
                wrapperClassName="mb-2"
              />
              <button type="submit" className="btn btn-outline-secondary btn-sm w-100">
                Open profile
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="col-12 col-lg-9">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
          <div>
            <h1 className="h3 mb-1">Home feed</h1>
            <p className="text-secondary mb-0">The latest from your community, newest first.</p>
          </div>
          <span className="badge bg-secondary-subtle text-secondary-emphasis">
            D-06 · WBS-5.5 Placeholder (06 / Home feed)
          </span>
        </div>

        <div className="card shadow-sm border-0 mb-3">
          <div className="card-body p-3 d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div className="d-flex align-items-center gap-3">
              <Avatar
                name={user?.displayName ?? 'Alperen KARA'}
                initials={user?.initials ?? 'AK'}
              />
              <span className="text-secondary">What are you working on?</span>
            </div>
            <Link to="/posts/new" className="btn btn-primary btn-sm px-3">
              + Create post
            </Link>
          </div>
        </div>

        <div className="card shadow-sm border-0 mb-3">
          <div className="card-body p-4">
            <div className="d-flex justify-content-between align-items-start mb-2">
              <div className="d-flex align-items-center gap-2">
                <Link to="/profile" className="text-decoration-none d-inline-flex">
                  <Avatar name="Alperen KARA" initials="AK" decorative />
                </Link>
                <div>
                  <Link to="/profile" className="fw-semibold small text-dark text-decoration-none">
                    Alperen KARA
                  </Link>
                  <div className="text-secondary small">@alperen &middot; 5 min ago</div>
                </div>
              </div>
              <span className="small text-secondary">Edit &middot; Delete</span>
            </div>
            <h2 className="h6 mb-1">A small experiment with open models.</h2>
            <p className="text-secondary small mb-3">
              Sharing what I learned about evaluation and real-world use.
            </p>
            <div className="d-flex justify-content-between align-items-center pt-2 border-top small text-secondary">
              <span>Like 12 &middot; Comments 3</span>
              <Link to="/posts/1" className="text-primary fw-medium">
                View post &rarr;
              </Link>
            </div>
          </div>
        </div>

        <div className="card shadow-sm border-0 mb-4">
          <div className="card-body p-4">
            <div className="d-flex align-items-center gap-2 mb-2">
              <Link to="/u/mira" className="text-decoration-none d-inline-flex">
                <Avatar name="Mira Chen" initials="MC" decorative />
              </Link>
              <div>
                <Link to="/u/mira" className="fw-semibold small text-dark text-decoration-none">
                  Mira Chen
                </Link>
                <div className="text-secondary small">@mira &middot; 12 min ago</div>
              </div>
            </div>
            <h2 className="h6 mb-1">A small experiment with open models.</h2>
            <p className="text-secondary small mb-3">
              Sharing what I learned about evaluation and real-world use.
            </p>
            <div className="d-flex justify-content-between align-items-center pt-2 border-top small text-secondary">
              <span>Like 12 &middot; Comments 3</span>
              <Link to="/posts/2" className="text-primary fw-medium">
                View post &rarr;
              </Link>
            </div>
          </div>
        </div>

        <div className="card border shadow-sm">
          <div className="card-body p-3">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
              <div>
                <span className="fw-semibold small">
                  Skeleton Connectivity Check (<code>useHealth</code> + <code>apiFetch</code>)
                </span>
                <div className="text-secondary small">
                  REST API prefix: <code>{API_BASE_URL}</code> &middot; Auth header:{' '}
                  <code>{accessToken ? 'Authorization: Bearer <token>' : 'none (guest)'}</code>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                {isFetching ? (
                  <LoadingSpinner
                    size="sm"
                    variant="secondary"
                    label="Checking..."
                    showLabel
                    inline
                  />
                ) : (
                  'Check GET /health'
                )}
              </button>
            </div>

            {healthData ? (
              <div className="alert alert-success py-2 px-3 mb-0 small">
                Backend healthy: <code>{JSON.stringify(healthData)}</code>
              </div>
            ) : null}

            {healthError ? (
<<<<<<< Updated upstream
              <div className="alert alert-warning py-2 px-3 mb-0 small" role="alert">
                <strong>{healthError instanceof ApiError ? 'ApiError thrown' : 'Error'}:</strong>{' '}
                <code>
                  [{healthError.code} / status {healthError.status}]
                </code>{' '}
                {healthError.message}
              </div>
=======
              <ErrorAlert
                variant="warning"
                title={healthError instanceof ApiError ? 'ApiError thrown' : 'Error'}
                message={`[${healthError.code} / status ${healthError.status}] ${healthError.message}`}
                onRetry={() => void refetch()}
                isRetrying={isFetching}
              />
>>>>>>> Stashed changes
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
