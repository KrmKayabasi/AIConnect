import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, EmptyState, ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import { env } from '@/config/env';
import { useAuth } from '@features/account';
import { ApiError, API_BASE_URL } from '@shared/api/client';
import { useHealth } from '@shared/hooks/useHealth';
import { normalizeProfilePath } from '@shared/utils/validators';

interface HomeLocationState {
  postDeleted?: boolean;
}

function ConnectivityCheck() {
  const { accessToken } = useAuth();
  const { data: healthData, error: healthError, isFetching, refetch } = useHealth();

  return (
    <section className="aic-card" aria-label="Connectivity check">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div>
          <span className="fw-semibold small">
            Skeleton Connectivity Check (<code>useHealth</code> + <code>apiFetch</code>)
          </span>
          <div className="text-body-secondary small">
            REST API prefix: <code>{API_BASE_URL}</code> &middot; Auth header:{' '}
            <code>{accessToken ? 'Authorization: Bearer <token>' : 'none (guest)'}</code>
          </div>
        </div>
        <button
          type="button"
          className="btn aic-btn-surface btn-sm"
          onClick={() => void refetch()}
          disabled={isFetching}
        >
          {isFetching ? (
            <LoadingSpinner size="sm" variant="secondary" label="Checking..." showLabel inline />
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
        <ErrorAlert
          variant="warning"
          title={healthError instanceof ApiError ? 'ApiError thrown' : 'Error'}
          message={`[${healthError.code} / status ${healthError.status}] ${healthError.message}`}
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : null}
    </section>
  );
}

/**
 * Home. The home-feed list (`GET /feed`, WBS-5.4) arrives in part 2; until then the page offers
 * the composer entry and a direct way to open a profile for the follow walkthrough.
 */
export function HomePage() {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as HomeLocationState | null;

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
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="home-title">
        <header className="aic-page-header">
          <h1 id="home-title" className="aic-page-title">
            Home
          </h1>
        </header>

        {locationState?.postDeleted ? (
          <div className="alert alert-success py-2 px-3 small mb-0" role="status">
            Your post was deleted.
          </div>
        ) : null}

        {isAuthenticated && user ? (
          <Link to="/posts/new" className="aic-card aic-composer-entry">
            <Avatar
              name={user.displayName}
              initials={user.initials}
              src={user.avatarUrl}
              tone="accent"
              decorative
            />
            <span className="aic-composer-entry-input">Create a post</span>
            <span className="btn btn-primary btn-sm px-3" aria-hidden="true">
              Post
            </span>
          </Link>
        ) : (
          <div className="aic-card d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <div className="fw-semibold">Join AI Connect</div>
              <div className="small text-body-secondary">
                Sign in or create an account to post and follow people.
              </div>
            </div>
            <div className="d-flex gap-2">
              <Link to="/login" className="btn aic-btn-surface btn-sm">
                Log in
              </Link>
              <Link to="/register" className="btn btn-primary btn-sm">
                Create account
              </Link>
            </div>
          </div>
        )}

        <div className="aic-card">
          <EmptyState
            title="Your home feed is on the way"
            description="Posts from you and the people you follow will appear here in the next release. For now, open a profile to follow people and read their posts."
            action={
              isAuthenticated ? (
                <Link to="/profile" className="btn aic-btn-surface btn-sm">
                  View your posts
                </Link>
              ) : undefined
            }
          />
        </div>

        {env.isDev ? <ConnectivityCheck /> : null}
      </section>

      <aside className="aic-page-rail" aria-label="Shortcuts">
        <section className="aic-card">
          <form onSubmit={handleOpenProfile} noValidate>
            <h2 className="aic-card-title mb-1">Have a profile link?</h2>
            <p className="aic-card-text mb-2">Visit someone you know.</p>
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
            <button type="submit" className="btn aic-btn-surface btn-sm w-100">
              Open profile
            </button>
          </form>
        </section>
      </aside>
    </div>
  );
}
