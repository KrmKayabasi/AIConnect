import { Link, Navigate, useOutletContext } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

const WHAT_YOU_CAN_DO = [
  {
    title: 'Post results',
    text: 'Share a chart, a clip or a quick finding with the people who follow you.',
  },
  {
    title: 'Write articles',
    text: 'Turn what worked into a longer write-up, organized by topic and tags.',
  },
  {
    title: 'Ask the hard questions',
    text: 'Open an issue and collect solutions from people who hit the same wall.',
  },
];

/**
 * What a signed-out visitor sees at `/`. AI Connect's content is members-only (every content
 * API needs a session), so instead of an empty feed this page explains the product and offers
 * sign-up and sign-in, as X does for signed-out visitors.
 */
export function WelcomePage() {
  const choose = useOutletContext<((s: string) => void) | undefined>();
  const { isAuthenticated } = useAuth();

  // A member who lands here (an old link, the back button) belongs on their feed.
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="aic-auth-form aic-welcome">
      <header>
        <h1 className="aic-auth-title">Join the people building with AI.</h1>
        <p className="aic-auth-subtitle">
          Posts, articles and open issues from practitioners, in one place.
        </p>
      </header>

      <ul className="aic-welcome-list">
        {WHAT_YOU_CAN_DO.map((item, index) => (
          <li key={item.title}>
            <button
              type="button"
              onMouseEnter={() => choose?.(['photo', 'write', 'ask'][index])}
              onFocus={() => choose?.(['photo', 'write', 'ask'][index])}
              onClick={() => choose?.(['photo', 'write', 'ask'][index])}
            >
              <strong>{item.title}</strong>
              <span>{item.text}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="aic-welcome-actions">
        <Link to="/register" className="btn btn-primary aic-auth-submit">
          Create account
        </Link>
        <p className="aic-auth-subtitle mb-0">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}
