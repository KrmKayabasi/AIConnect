import { useQuery } from '@tanstack/react-query';
import { Link, Outlet } from 'react-router-dom';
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
  return (
    <div className="aic-auth">
      <aside className="aic-auth-panel">
        <Link to="/" className="aic-auth-brand" aria-label="AI Connect home">
          <Logo size={32} />
        </Link>

        <div className="aic-auth-pitch">
          <p className="aic-auth-headline">Where AI builders share what actually worked.</p>
          <PlatformProof />
        </div>
      </aside>

      <main className="aic-auth-main">
        <Outlet />
      </main>
    </div>
  );
}
