import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

interface LocationRedirectState {
  from?: {
    pathname?: string;
  };
}

export function LoginPage() {
  const { login, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationRedirectState | null;
  const redirectTarget = state?.from?.pathname || '/';

  const [email, setEmail] = useState('alperen@example.com');
  const [password, setPassword] = useState('placeholder-password');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login({ email });
    navigate(redirectTarget, { replace: true });
  };

  return (
    <div className="aic-auth-form mx-auto">
      <div className="mb-4">
        <span className="badge bg-secondary-subtle text-secondary-emphasis mb-2">
          D-05 · WBS-4.4 Placeholder (02 / Log in)
        </span>
        <h1 className="h3 mb-1">Welcome back</h1>
        <p className="text-secondary mb-0">Log in to your AI Connect account.</p>
      </div>

      {state?.from?.pathname ? (
        <div className="alert alert-secondary py-2 small" role="status">
          Sign in with the skeleton stub session to continue to{' '}
          <code>{state.from.pathname}</code>.
        </div>
      ) : null}

      {isAuthenticated && user ? (
        <div className="alert alert-light border py-2 small">
          Currently signed in as <strong>{user.displayName}</strong> (@{user.username}).{' '}
          <Link to="/profile">Open profile</Link>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate>
        <div className="mb-3">
          <label htmlFor="login-email" className="form-label small fw-medium">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            className="form-control"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="alperen@example.com"
            autoComplete="email"
            required
          />
        </div>

        <div className="mb-4">
          <label htmlFor="login-password" className="form-label small fw-medium">
            Password
          </label>
          <div className="input-group">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              className="form-control"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <button
          type="submit"
          className="btn btn-dark w-100 mb-3"
          disabled={!email.trim() || !password.trim()}
        >
          Log in (Stub Session)
        </button>
      </form>

      <p className="small text-secondary mb-0">
        New to AI Connect?{' '}
        <Link to="/register" className="fw-medium text-dark text-decoration-none">
          Sign up &rarr;
        </Link>
      </p>
    </div>
  );
}
