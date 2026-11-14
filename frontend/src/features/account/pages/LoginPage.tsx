import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorAlert, FormField, InfoIcon, LoadingSpinner } from '@/components/ui';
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
    title?: string;
    message: string;
    variant: 'danger' | 'warning';
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null);
  const submittingRef = useRef(false);
  const isRateLimited = rateLimitedUntil !== null;

  // 429: keep the submit button locked until the Retry-After window has passed.
  useEffect(() => {
    if (rateLimitedUntil === null) {
      return undefined;
    }
    const timer = setTimeout(
      () => {
        setRateLimitedUntil(null);
        setBannerError(null);
      },
      Math.max(0, rateLimitedUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [rateLimitedUntil]);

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
    if (submittingRef.current || isRateLimited) {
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
        const retrySeconds = Number(parsed.retryAfterSeconds);
        setRateLimitedUntil(
          Date.now() +
            (Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds : 900) * 1000,
        );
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
    <div className="aic-auth-form">
      <header className="mb-4">
        <h1 className="aic-auth-title">Welcome back</h1>
        <p className="aic-auth-subtitle">
          New to AI Connect? <Link to="/register">Create an account &rarr;</Link>
        </p>
      </header>

      {state?.registered ? (
        <div className="alert alert-success small mb-3" role="status">
          {state.message ||
            'Account created successfully. Please sign in with your new credentials.'}
        </div>
      ) : null}

      {isSessionExpiredRedirect ? (
        <div className="alert alert-info d-flex align-items-start gap-2 mb-3" role="status">
          <InfoIcon className="flex-shrink-0 mt-1" />
          <div className="small">
            <div className="fw-semibold">Session expired</div>
            <div>Your session has expired. Please sign in again to continue.</div>
          </div>
        </div>
      ) : null}

      {state?.from?.pathname && !isSessionExpiredRedirect ? (
        <div className="alert alert-info small mb-3" role="status">
          Please sign in to continue to <code>{state.from.pathname}</code>.
        </div>
      ) : null}

      {isAuthenticated && user ? (
        <div className="alert alert-secondary small mb-3" role="status">
          Currently signed in as <strong>{user.displayName}</strong> (@{user.username}).{' '}
          <Link to="/profile">Open profile</Link>
        </div>
      ) : null}

      {bannerError ? (
        <ErrorAlert
          variant={bannerError.variant}
          title={bannerError.title}
          message={bannerError.message}
          onDismiss={isRateLimited ? undefined : () => setBannerError(null)}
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
          wrapperClassName="mb-0"
          disabled={isSubmitting}
          required
        />

        <button
          type="submit"
          className="btn btn-primary w-100 aic-auth-submit"
          disabled={isSubmitting || isRateLimited}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? (
            <LoadingSpinner size="sm" variant="inherit" label="Signing in..." showLabel inline />
          ) : (
            'Log in'
          )}
        </button>
      </form>
    </div>
  );
}
