import { consumeFirstVisit } from '../firstVisit';
import { LoginRejected } from '@/components/motion/authReaction';
import { useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorAlert, FormField, InfoIcon, PendingLabel } from '@/components/ui';
import {
  formatRetryAfterMinutes,
  validateLoginIdentifier,
  validateLoginPassword,
} from '@shared/utils/validators';
import { focusFirstInvalidField, sanitizeNextPath } from '@shared/utils/navigation';
import type { LoginRequest } from '@/types/account';
import { parseAccountApiError } from '../api/accountErrors';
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
    search?: string;
    hash?: string;
  };
  registered?: boolean;
  accountDeleted?: boolean;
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
  const {
    login,
    isAuthenticated,
    user,
    sessionExpired: authSessionExpired,
    clearSessionExpired,
  } = useAuth();
  const navigate = useNavigate();
  const reactToRejection = useContext(LoginRejected);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const state = location.state as LoginLocationState | null;
  // Shown once: the browser keeps history state across a reload, so it is taken out of there.
  const [notice] = useState(() => (state?.accountDeleted || state?.registered ? state : null));
  useEffect(() => {
    if (!state?.accountDeleted && !state?.registered) return;
    const { from, username } = state;
    navigate(
      { search: location.search, hash: location.hash },
      { replace: true, state: { from, username } },
    );
  }, [state, navigate, location.search, location.hash]);

  const stateFromPath = state?.from
    ? `${state.from.pathname ?? '/'}${state.from.search ?? ''}${state.from.hash ?? ''}`
    : null;
  const nextParam = searchParams.get('next')?.trim();
  const redirectTarget = sanitizeNextPath(nextParam || stateFromPath, '/');

  const [latchedAuthExpired, setLatchedAuthExpired] = useState(authSessionExpired);
  useEffect(() => {
    if (authSessionExpired) {
      setLatchedAuthExpired(true);
      clearSessionExpired();
    }
  }, [authSessionExpired, clearSessionExpired]);

  const reasonParam = searchParams.get('reason') ?? searchParams.get('expired');
  const isSessionExpiredRedirect = Boolean(
    sessionExpired ||
    authSessionExpired ||
    latchedAuthExpired ||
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
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const pendingFocusFieldsRef = useRef<string[]>([]);
  const isRateLimited = rateLimitedUntil !== null;

  useEffect(() => {
    if (isSubmitting || pendingFocusFieldsRef.current.length === 0) {
      return;
    }
    const fieldsToFocus = pendingFocusFieldsRef.current;
    pendingFocusFieldsRef.current = [];
    focusFirstInvalidField(formRef.current, fieldsToFocus);
  }, [isSubmitting, apiFieldErrors]);

  // 429: keep the submit button locked until the Retry-After window has passed.
  useEffect(() => {
    if (rateLimitedUntil === null) {
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remainingMs = Math.max(0, rateLimitedUntil - Date.now());
      timer = setTimeout(
        () => {
          const remainingAfterTick = rateLimitedUntil - Date.now();
          if (remainingAfterTick > 0) {
            schedule();
            return;
          }
          setRateLimitedUntil(null);
          setBannerError(null);
        },
        Math.min(remainingMs, 2_147_483_647),
      );
    };
    schedule();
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

  const submitLogin = async () => {
    if (submittingRef.current || isRateLimited) {
      return;
    }

    setHasAttemptedSubmit(true);
    setBannerError(null);
    setApiFieldErrors({});

    const invalidClientFields: string[] = [];
    if (clientErrors.identifier) {
      invalidClientFields.push('identifier');
    }
    if (clientErrors.password) {
      invalidClientFields.push('password');
    }
    if (invalidClientFields.length > 0) {
      focusFirstInvalidField(formRef.current, invalidClientFields);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    const payload: LoginRequest = {
      identifier: identifier.trim(),
      password,
    };

    try {
      const member = await (onSubmitLogin ?? login)(payload);
      const firstVisit = member && consumeFirstVisit(member.id);
      setLatchedAuthExpired(false);
      clearSessionExpired();
      navigate(firstVisit ? '/welcome?tour=1' : redirectTarget, { replace: true });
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
        pendingFocusFieldsRef.current = ['identifier', 'password'].filter((name) =>
          Boolean(nextFieldErrors[name as keyof LoginFieldErrors]),
        );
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
        reactToRejection();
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

      {notice?.accountDeleted ? (
        <div className="alert alert-info small mb-3" role="status">
          {notice.message || 'Your account was deleted.'}
        </div>
      ) : null}

      {notice?.registered ? (
        <div className="alert alert-success small mb-3" role="status">
          {notice.message ||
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

      {redirectTarget !== '/' && !isSessionExpiredRedirect ? (
        <div className="alert alert-info small mb-3" role="status">
          Please sign in to continue to <code>{redirectTarget}</code>.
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

      <form ref={formRef} onSubmit={handleSubmit} noValidate aria-label="Sign in form">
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
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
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
          enterKeyHint="done"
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
          <PendingLabel pending={isSubmitting} pendingLabel="Signing in...">
            Log in
          </PendingLabel>
        </button>
      </form>
    </div>
  );
}
