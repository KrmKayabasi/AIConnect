import { markRegistered } from '../firstVisit';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import {
  validateEmailField,
  validatePasswordConfirmation,
  validateRegistrationPassword,
  validateUsername,
} from '@shared/utils/validators';
import { focusFirstInvalidField } from '@shared/utils/navigation';
import type { RegisterRequest } from '@/types/account';
import { parseAccountApiError } from '../api/accountErrors';
import { useAuth } from '../hooks/useAuth';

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

export function RegisterPage({ onSubmitRegister, initialValues }: RegisterPageProps = {}) {
  const { register, clearSessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as RegisterLocationState | null;

  useEffect(() => {
    clearSessionExpired();
  }, [clearSessionExpired]);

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
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const pendingFocusFieldsRef = useRef<string[]>([]);

  useEffect(() => {
    if (isSubmitting || pendingFocusFieldsRef.current.length === 0) {
      return;
    }
    const fieldsToFocus = pendingFocusFieldsRef.current;
    pendingFocusFieldsRef.current = [];
    focusFirstInvalidField(formRef.current, fieldsToFocus);
  }, [isSubmitting, apiFieldErrors]);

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

    const invalidClientFields: string[] = [];
    if (clientErrors.username) {
      invalidClientFields.push('username');
    }
    if (clientErrors.email) {
      invalidClientFields.push('email');
    }
    if (clientErrors.password) {
      invalidClientFields.push('password');
    }
    if (clientErrors.confirmPassword) {
      invalidClientFields.push('confirmPassword');
    }
    if (invalidClientFields.length > 0) {
      focusFirstInvalidField(formRef.current, invalidClientFields);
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
      if (onSubmitRegister) {
        await onSubmitRegister(payload);
      } else {
        const member = await register(payload);
        markRegistered(member.id);
      }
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
        pendingFocusFieldsRef.current = ['username', 'email', 'password', 'confirmPassword'].filter(
          (name) => Boolean(nextApiFieldErrors[name as keyof RegisterFieldErrors]),
        );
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
    <div className="aic-auth-form">
      <header className="mb-4">
        <h1 className="aic-auth-title">Create your account</h1>
        <p className="aic-auth-subtitle">
          Already a member? <Link to="/login">Log in &rarr;</Link>
        </p>
      </header>

      {locationState?.accountDeleted ? (
        <div className="alert alert-info small mb-3" role="status">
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

      <form ref={formRef} onSubmit={handleSubmit} noValidate aria-label="Sign up form">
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
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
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
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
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
          enterKeyHint="next"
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
          enterKeyHint="done"
          error={confirmPasswordError}
          wrapperClassName="mb-0"
          disabled={isSubmitting}
          required
        />

        <button
          type="submit"
          className="btn btn-primary w-100 aic-auth-submit"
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

      <p className="aic-auth-note">
        Your username is also your display name. You can change the display name later from Edit
        profile.
      </p>
    </div>
  );
}
