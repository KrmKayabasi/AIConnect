import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import {
  validateEmailField,
  validatePasswordConfirmation,
  validateRegistrationPassword,
  validateUsername,
} from '@shared/utils/validators';
import type { RegisterRequest } from '@/types/account';
import { parseAccountApiError } from '../api/accountMocks';

export interface RegisterFormValues {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface RegisterPageProps {
  /** Optional custom submit handler (used by WBS-4.4b API integration and unit tests). */
  onSubmitRegister?: (payload: RegisterRequest) => Promise<void>;
  /** Optional initial field values. */
  initialValues?: Partial<RegisterFormValues>;
}

interface RegisterFieldErrors {
  username?: string | null;
  email?: string | null;
  password?: string | null;
  confirmPassword?: string | null;
}

interface RegisterLocationState {
  accountDeleted?: boolean;
  message?: string;
}

async function defaultRegisterHandler(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 25);
  });
}

export function RegisterPage({ onSubmitRegister, initialValues }: RegisterPageProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as RegisterLocationState | null;

  const [username, setUsername] = useState(initialValues?.username ?? '');
  const [email, setEmail] = useState(initialValues?.email ?? '');
  const [password, setPassword] = useState(initialValues?.password ?? '');
  const [confirmPassword, setConfirmPassword] = useState(initialValues?.confirmPassword ?? '');

  const [touched, setTouched] = useState<Record<keyof RegisterFormValues, boolean>>({
    username: false,
    email: false,
    password: false,
    confirmPassword: false,
  });
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<RegisterFieldErrors>({});
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const clientErrors: RegisterFieldErrors = {
    username: validateUsername(username),
    email: validateEmailField(email),
    password: validateRegistrationPassword(password, username, email),
    confirmPassword: validatePasswordConfirmation(password, confirmPassword),
  };

  const usernameError =
    apiFieldErrors.username ??
    (hasAttemptedSubmit || touched.username ? clientErrors.username : null);
  const emailError =
    apiFieldErrors.email ?? (hasAttemptedSubmit || touched.email ? clientErrors.email : null);
  const passwordError =
    apiFieldErrors.password ??
    (hasAttemptedSubmit || touched.password ? clientErrors.password : null);
  const confirmPasswordError =
    apiFieldErrors.confirmPassword ??
    (hasAttemptedSubmit ||
    touched.confirmPassword ||
    (confirmPassword.length > 0 && password !== confirmPassword)
      ? clientErrors.confirmPassword
      : null);

  const submitRegistration = async () => {
    if (submittingRef.current) {
      return;
    }

    setHasAttemptedSubmit(true);
    setServiceError(null);
    setApiFieldErrors({});

    const hasClientError = Boolean(
      clientErrors.username ||
      clientErrors.email ||
      clientErrors.password ||
      clientErrors.confirmPassword,
    );
    if (hasClientError) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    const payload: RegisterRequest = {
      username: username.trim(),
      email: email.trim().toLowerCase(),
      password,
    };

    try {
      const handler = onSubmitRegister ?? defaultRegisterHandler;
      await handler(payload);
      navigate('/login', {
        replace: true,
        state: {
          registered: true,
          username: payload.username,
          message: 'Account created successfully. Please sign in with your new credentials.',
        },
      });
    } catch (error) {
      const parsed = parseAccountApiError(error);
      const nextApiFieldErrors: RegisterFieldErrors = {};

      if (parsed.fieldErrors.username) {
        nextApiFieldErrors.username = parsed.fieldErrors.username;
      }
      if (parsed.fieldErrors.email) {
        nextApiFieldErrors.email = parsed.fieldErrors.email;
      }
      if (parsed.fieldErrors.password) {
        nextApiFieldErrors.password = parsed.fieldErrors.password;
      }
      if (parsed.fieldErrors.confirmPassword || parsed.fieldErrors.confirm_password) {
        nextApiFieldErrors.confirmPassword =
          parsed.fieldErrors.confirmPassword ?? parsed.fieldErrors.confirm_password;
      }

      if (Object.keys(nextApiFieldErrors).length > 0) {
        setApiFieldErrors(nextApiFieldErrors);
      } else {
        // Service error keeps everything except the password (FR-01 / UC-01 / Issue #35)
        setPassword('');
        setConfirmPassword('');
        setTouched((prev) => ({
          ...prev,
          password: false,
          confirmPassword: false,
        }));
        setHasAttemptedSubmit(false);
        setServiceError(parsed.detail);
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitRegistration();
  };

  return (
    <div className="aic-auth-form mx-auto">
      <div className="mb-4">
        <h1 className="h3 mb-1">Create your account</h1>
        <p className="text-secondary mb-0">
          Join the conversation about AI. Your username is your initial display name.
        </p>
      </div>

      {locationState?.accountDeleted ? (
        <div className="alert alert-info py-2 px-3 small mb-3" role="status">
          {locationState.message || 'Your account has been permanently deleted.'}
        </div>
      ) : null}

      {serviceError ? (
        <ErrorAlert
          title="Could not create your account"
          message={serviceError}
          className="mb-3"
          retryLabel="Dismiss"
          onRetry={() => setServiceError(null)}
        />
      ) : null}

      <form onSubmit={handleSubmit} noValidate aria-label="Sign up form">
        <FormField
          id="register-username"
          name="username"
          label="Username"
          type="text"
          value={username}
          onChange={(event) => {
            setUsername(event.target.value);
            if (apiFieldErrors.username) {
              setApiFieldErrors((prev) => ({ ...prev, username: null }));
            }
          }}
          onBlur={() => setTouched((prev) => ({ ...prev, username: true }))}
          placeholder="alperen_kara"
          autoComplete="username"
          hint="3–30 characters: letters, digits, and underscores."
          error={usernameError}
          disabled={isSubmitting}
          required
        />

        <FormField
          id="register-email"
          name="email"
          label="E-mail"
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (apiFieldErrors.email) {
              setApiFieldErrors((prev) => ({ ...prev, email: null }));
            }
          }}
          onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
          placeholder="you@example.com"
          autoComplete="email"
          hint="We use your e-mail for sign-in and account recovery."
          error={emailError}
          disabled={isSubmitting}
          required
        />

        <FormField
          id="register-password"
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
          autoComplete="new-password"
          hint="At least 8 characters; must differ from your username and e-mail."
          error={passwordError}
          disabled={isSubmitting}
          required
        />

        <FormField
          id="register-confirm-password"
          name="confirmPassword"
          label="Confirm password"
          type="password"
          enablePasswordToggle
          value={confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value);
            if (apiFieldErrors.confirmPassword) {
              setApiFieldErrors((prev) => ({ ...prev, confirmPassword: null }));
            }
          }}
          onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
          autoComplete="new-password"
          error={confirmPasswordError}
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
            <LoadingSpinner
              size="sm"
              variant="inherit"
              label="Creating account..."
              showLabel
              inline
            />
          ) : (
            'Create account'
          )}
        </button>
      </form>

      <p className="small text-secondary mb-0">
        Already a member?{' '}
        <Link to="/login" className="fw-medium text-primary">
          Log in &rarr;
        </Link>
      </p>
    </div>
  );
}
