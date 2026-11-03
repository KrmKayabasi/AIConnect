import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export function RegisterPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('Alperen KARA');
  const [username, setUsername] = useState('alperen');
  const [email, setEmail] = useState('alperen@example.com');
  const [password, setPassword] = useState('placeholder-password');
  const [confirmPassword, setConfirmPassword] = useState('placeholder-password');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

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
        <div className="mb-3">
          <label htmlFor="register-display-name" className="form-label small fw-medium">
            Display name
          </label>
          <input
            id="register-display-name"
            type="text"
            className="form-control"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        </div>

        <div className="mb-3">
          <label htmlFor="register-username" className="form-label small fw-medium">
            Username
          </label>
          <input
            id="register-username"
            type="text"
            className="form-control"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </div>

        <div className="mb-3">
          <label htmlFor="register-email" className="form-label small fw-medium">
            Email
          </label>
          <input
            id="register-email"
            type="email"
            className="form-control"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="mb-3">
          <label htmlFor="register-password" className="form-label small fw-medium">
            Password
          </label>
          <div className="input-group">
            <input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              className="form-control"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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

        <div className="mb-4">
          <label htmlFor="register-confirm-password" className="form-label small fw-medium">
            Confirm password
          </label>
          <div className="input-group">
            <input
              id="register-confirm-password"
              type={showConfirmPassword ? 'text' : 'password'}
              className="form-control"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
            >
              {showConfirmPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <button type="submit" className="btn btn-dark w-100 mb-3" disabled={!isFormValid}>
          Create account (Stub Session)
        </button>
      </form>

      <p className="small text-secondary mb-0">
        Already a member?{' '}
        <Link to="/login" className="fw-medium text-dark text-decoration-none">
          Log in &rarr;
        </Link>
      </p>
    </div>
  );
}
