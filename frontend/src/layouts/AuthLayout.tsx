import { useState } from 'react';
import { Mascot } from '@/components/motion/Mascot';
import { ThemeSwitch } from '@/components/motion/ThemeSwitch';
import { LoginRejected } from '@/components/motion/authReaction';
import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Logo } from '@/components/ui';
import { getPlatformStats } from '@features/account';

const numberFormat = new Intl.NumberFormat('en-US');

function plural(count: number, one: string, many: string) {
  return `${numberFormat.format(count)} ${count === 1 ? one : many}`;
}

/** Live member and community counts; nothing is shown until they arrive (no made-up figures). */
function PlatformProof() {
  const { data } = useQuery({
    queryKey: ['platform-stats'],
    queryFn: ({ signal }) => getPlatformStats(signal),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  if (!data || data.members === 0) {
    return null;
  }
  return (
    <dl className="aic-auth-proof">
      <div>
        <dt>Members</dt>
        <dd>{plural(data.members, 'builder', 'builders')}</dd>
      </div>
      {data.communities > 0 ? (
        <div>
          <dt>Communities</dt>
          <dd>{plural(data.communities, 'community', 'communities')}</dd>
        </div>
      ) : null}
    </dl>
  );
}

// Split auth shell: brand panel (top band below lg) + centered form column.
export function AuthLayout() {
  const { pathname } = useLocation();
  return <AuthScene key={pathname} />;
}

function AuthScene() {
  const { pathname } = useLocation();
  const registering = pathname === '/register';
  const [action, setAction] = useState('idle');
  const [handle, setHandle] = useState('');
  const [mail, setMail] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [failures, setFailures] = useState(0);
  function track(target: EventTarget) {
    if (registering && target instanceof HTMLInputElement) {
      if (target.name === 'username')
        setHandle(/^[a-zA-Z0-9_]{1,30}$/.test(target.value) ? target.value : '');
      setMail(target.name === 'email');
    }
    setHidden(target instanceof HTMLInputElement && target.autocomplete.endsWith('-password'));
  }
  return (
    <div className="aic-auth">
      <aside className="aic-auth-panel">
        <Link to="/" className="aic-auth-brand" aria-label="AI Connect home">
          <Logo size={32} />
        </Link>

        <Mascot
          workspace={pathname === '/welcome' ? action : undefined}
          hidden={hidden}
          failures={failures}
          greeting={registering ? (handle ? '@' + handle : 'Welcome!') : undefined}
          mail={mail}
        />
        <div className="aic-auth-pitch">
          <p className="aic-auth-headline">Where AI builders share what actually worked.</p>
          <PlatformProof />
        </div>
      </aside>

      <main
        className="aic-auth-main"
        onFocusCapture={(e) => track(e.target)}
        onInputCapture={(e) => track(e.target)}
        onBlurCapture={() => {
          setHidden(false);
          setMail(false);
        }}
      >
        <ThemeSwitch />
        <LoginRejected.Provider
          value={() => {
            setHidden(false);
            setFailures((n) => n + 1);
          }}
        >
          <Outlet context={setAction} />
        </LoginRejected.Provider>
      </main>
    </div>
  );
}
