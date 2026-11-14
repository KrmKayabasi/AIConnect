import { Link, Outlet } from 'react-router-dom';

const COMMUNITY_FACES = [
  { initials: 'MC', tone: 'accent' },
  { initials: 'OG', tone: 'paper' },
  { initials: 'KK', tone: 'ink' },
  { initials: 'AM', tone: 'wash' },
] as const;

// Split auth shell: gradient brand panel (top band below lg) + centered form column.
export function AuthLayout() {
  return (
    <div className="aic-auth">
      <aside className="aic-auth-panel">
        <Link to="/" className="aic-auth-brand" aria-label="AI Connect home">
          <span className="aic-brand-mark" aria-hidden="true">
            A
          </span>
          <span>AI Connect</span>
        </Link>

        <div className="aic-auth-pitch">
          <p className="aic-auth-headline">Where AI builders share what actually worked.</p>

          <div className="aic-auth-proof">
            <div className="aic-auth-faces" aria-hidden="true">
              {COMMUNITY_FACES.map((face) => (
                <span key={face.initials} className={`aic-auth-face aic-auth-face--${face.tone}`}>
                  {face.initials}
                </span>
              ))}
            </div>
            <span>Join 2,400+ builders in 38 communities</span>
          </div>
        </div>
      </aside>

      <main className="aic-auth-main">
        <Outlet />
      </main>
    </div>
  );
}
