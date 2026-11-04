import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FormField } from '@/components/ui';
import { useAuth } from '../hooks/useAuth';

export function RegisterPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('Alperen KARA');
  const [username, setUsername] = useState('alperen');
  const [email, setEmail] = useState('alperen@example.com');
  const [password, setPassword] = useState('placeholder-password');
  const [confirmPassword, setConfirmPassword] = useState('placeholder-password');

  const passwordMismatchError =
    confirmPassword.length > 0 && password !== confirmPassword ? 'Passwords do not match.' : null;

  const isFormValid =
    Boolean(displayName.trim()) &&
    Boolean(username.trim()) &&
    Boolean(email.trim()) &&
    Boolean(password) &&
    password === confirmPassword;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isFormValid) {
      return;
    }
    login({ displayName, username, email });
    navigate('/', { replace: true });
  };

  return (
    <div className="aic-auth-form mx-auto">
      <div className="mb-4">
        <span className="badge bg-secondary-subtle text-secondary-emphasis mb-2">
          D-05 · WBS-4.4 Placeholder (01 / Sign up)
        </span>
        <h1 className="h3 mb-1">Create your account</h1>
        <p className="text-secondary mb-0">Join the conversation about AI.</p>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="register-display-name"
          label="Display name"
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          required
        />

        <FormField
          id="register-username"
          label="Username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />

        <FormField
          id="register-email"
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />

        <FormField
          id="register-password"
          label="Password"
          type="password"
          enablePasswordToggle
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
        />

        <FormField
          id="register-confirm-password"
          label="Confirm password"
          type="password"
          enablePasswordToggle
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          error={passwordMismatchError}
          wrapperClassName="mb-4"
          required
        />

        <button type="submit" className="btn btn-primary w-100 mb-3" disabled={!isFormValid}>
          Create account (Stub Session)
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
