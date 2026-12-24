import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

const WHAT_YOU_CAN_DO = [
  {
    title: 'Share something you love',
    text: 'Post a discovery, a funny AI fail, a meme or a clip that made your day.',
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
  const [params] = useSearchParams();

  // A member who lands here (an old link, the back button) belongs on their feed.
  if (isAuthenticated && params.get('tour') !== '1') {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="aic-auth-form aic-welcome">
      <header>
        <h1 className="aic-auth-title">
          {isAuthenticated ? 'Explore AI Connect.' : 'Join the people building with AI.'}
        </h1>
        <p className="aic-auth-subtitle">
          {isAuthenticated
            ? 'Try the three activities below, then let me show you around Home.'
            : 'Posts, articles and open issues from practitioners, in one place.'}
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
        {isAuthenticated ? (
          <Link
            to="/"
            replace
            state={{ homeTour: true }}
            className="btn btn-primary aic-auth-submit"
          >
            Start Connect
          </Link>
        ) : (
          <>
            <Link to="/register" className="btn btn-primary aic-auth-submit">
              Create account
            </Link>
            <p className="aic-auth-subtitle mb-0">
              Already have an account? <Link to="/login">Log in</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
