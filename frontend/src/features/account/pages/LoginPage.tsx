import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import {
  formatRetryAfterMinutes,
  validateLoginIdentifier,
  validateLoginPassword,
} from '@shared/utils/validators';
import type { LoginRequest } from '@/types/account';
import { parseAccountApiError } from '../api/accountMocks';
import { useAuth } from '../hooks/useAuth';

export interface LoginFormValues {
  identifier: string;
  password: string;
}

export interface LoginPageProps {
  /** Optional custom submit handler (used by WBS-4.4b API integration and unit tests). */
  onSubmitLogin?: (payload: LoginRequest) => Promise<void>;
  /** Optional initial field values. */
  initialValues?: Partial<LoginFormValues>;
  /** Optional explicit flag for session-expired banner after failed refresh. */
  sessionExpired?: boolean;
}

interface LoginLocationState {
  from?: {
    pathname?: string;
  };
  registered?: boolean;
  username?: string;
  message?: string;
  sessionExpired?: boolean;
  reason?: string;
}

interface LoginFieldErrors {
  identifier?: string | null;
  password?: string | null;
}

export function LoginPage({ onSubmitLogin, initialValues, sessionExpired }: LoginPageProps = {}) {
  const { login, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const state = location.state as LoginLocationState | null;
  const redirectTarget = state?.from?.pathname || '/';

  const reasonParam = searchParams.get('reason') ?? searchParams.get('expired');
  const isSessionExpiredRedirect = Boolean(
    sessionExpired ||
    state?.sessionExpired ||
    state?.reason === 'session_expired' ||
    state?.reason === 'session-expired' ||
    reasonParam === 'session_expired' ||
    reasonParam === 'session-expired' ||
    reasonParam === '1' ||
    reasonParam === 'true',
  );

  const [identifier, setIdentifier] = useState(initialValues?.identifier ?? state?.username ?? '');
  const [password, setPassword] = useState(initialValues?.password ?? '');
  const [touched, setTouched] = useState<Record<keyof LoginFormValues, boolean>>({
    identifier: false,
    password: false,
  });
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<LoginFieldErrors>({});
  const [bannerError, setBannerError] = useState<{
    title: string;
    message: string;
    variant: 'danger' | 'warning';
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const clientErrors: LoginFieldErrors = {
    identifier: validateLoginIdentifier(identifier),
    password: validateLoginPassword(password),
  };

  const identifierError =
    apiFieldErrors.identifier ??
    (hasAttemptedSubmit || touched.identifier ? clientErrors.identifier : null);
  const passwordError =
    apiFieldErrors.password ??
    (hasAttemptedSubmit || touched.password ? clientErrors.password : null);

  const defaultLoginHandler = async (payload: LoginRequest) => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
    const trimmed = payload.identifier.trim();
    const isEmail = trimmed.includes('@');
    const derivedUsername = isEmail ? trimmed.split('@')[0] || 'alperen' : trimmed;
    login({
      username: derivedUsername,
      displayName: derivedUsername,
      email: isEmail ? trimmed : `${derivedUsername}@example.com`,
    });
  };

  const submitLogin = async () => {
    if (submittingRef.current) {
      return;
    }

    setHasAttemptedSubmit(true);
    setBannerError(null);
    setApiFieldErrors({});

    if (clientErrors.identifier || clientErrors.password) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    const payload: LoginRequest = {
      identifier: identifier.trim(),
      password,
    };

    try {
      const handler = onSubmitLogin ?? defaultLoginHandler;
      await handler(payload);
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      const parsed = parseAccountApiError(error);
      const nextFieldErrors: LoginFieldErrors = {};

      if (
        parsed.fieldErrors.identifier ||
        parsed.fieldErrors.username ||
        parsed.fieldErrors.email
      ) {
        nextFieldErrors.identifier =
          parsed.fieldErrors.identifier ?? parsed.fieldErrors.username ?? parsed.fieldErrors.email;
      }
      if (parsed.fieldErrors.password) {
        nextFieldErrors.password = parsed.fieldErrors.password;
      }

      if (Object.keys(nextFieldErrors).length > 0) {
        setApiFieldErrors(nextFieldErrors);
      } else if (parsed.status === 429 || parsed.code === 'rate_limited') {
        setBannerError({
          title: 'Too many sign-in attempts',
          message: formatRetryAfterMinutes(parsed.retryAfterSeconds),
          variant: 'warning',
        });
      } else if (parsed.status === 401 || parsed.code === 'invalid_credentials') {
        // UC-02 5a / US-02: one generic error for wrong credentials without revealing which field failed
        setPassword('');
        setTouched((prev) => ({ ...prev, password: false }));
        setHasAttemptedSubmit(false);
        setBannerError({
          title: 'Sign-in failed',
          message: 'Invalid username/e-mail or password.',
          variant: 'danger',
        });
      } else {
        setBannerError({
          title: 'Sign-in unavailable',
          message: parsed.detail,
          variant: 'danger',
        });
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitLogin();
  };

  return (
    <div className="aic-auth-form mx-auto">
      <div className="mb-4">
        <h1 className="h3 mb-1">Welcome back</h1>
        <p className="text-secondary mb-0">Log in to your AI Connect account.</p>
      </div>

      {state?.registered ? (
        <div className="alert alert-success py-2 px-3 small mb-3" role="status">
          {state.message ||
            'Account created successfully. Please sign in with your new credentials.'}
        </div>
      ) : null}

      {isSessionExpiredRedirect ? (
        <ErrorAlert
          variant="warning"
          title="Session expired"
          message="Your session has expired. Please sign in again to continue."
          className="mb-3"
        />
      ) : null}

      {state?.from?.pathname && !isSessionExpiredRedirect ? (
        <div className="alert alert-secondary py-2 px-3 small mb-3" role="status">
          Please sign in to continue to <code>{state.from.pathname}</code>.
        </div>
      ) : null}

      {isAuthenticated && user ? (
        <div className="alert alert-light border py-2 px-3 small mb-3">
          Currently signed in as <strong>{user.displayName}</strong> (@{user.username}).{' '}
          <Link to="/profile">Open profile</Link>
        </div>
      ) : null}

      {bannerError ? (
        <ErrorAlert
          variant={bannerError.variant}
          title={bannerError.title}
          message={bannerError.message}
          className="mb-3"
        />
      ) : null}

      <form onSubmit={handleSubmit} noValidate aria-label="Sign in form">
        <FormField
          id="login-identifier"
          name="identifier"
          label="Username or e-mail"
          type="text"
          value={identifier}
          onChange={(event) => {
            setIdentifier(event.target.value);
            if (apiFieldErrors.identifier) {
              setApiFieldErrors((prev) => ({ ...prev, identifier: null }));
            }
          }}
          onBlur={() => setTouched((prev) => ({ ...prev, identifier: true }))}
          placeholder="alperen or alperen@example.com"
          autoComplete="username"
          error={identifierError}
          disabled={isSubmitting}
          required
        />

        <FormField
          id="login-password"
          name="password"
          label="Password"
          type="password"
          enablePasswordToggle
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (apiFieldErrors.password) {
              setApiFieldErrors((prev) => ({ ...prev, password: null }));
            }
          }}
          onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
          autoComplete="current-password"
          error={passwordError}
          wrapperClassName="mb-4"
          disabled={isSubmitting}
          required
        />

        <button
          type="submit"
          className="btn btn-primary w-100 mb-3"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? (
            <LoadingSpinner size="sm" variant="inherit" label="Signing in..." showLabel inline />
          ) : (
            'Log in'
          )}
        </button>
      </form>

      <p className="small text-secondary mb-0">
        New to AI Connect?{' '}
        <Link to="/register" className="fw-medium text-primary">
          Sign up &rarr;
        </Link>
      </p>
    </div>
  );
}
