import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useProfile } from '../hooks/useProfile';
import { Avatar } from '@/components/ui';
function Orbits({ name, following }: { name: string; following: boolean }) {
  const { user } = useAuth();
  const own = useProfile(user?.username);
  const other = useProfile(name);
  if (!own.data || !other.data)
    return (
      <span role="status">
        {own.isError || other.isError ? 'Profiles unavailable' : 'Looking up interests…'}
      </span>
    );
  const tags = own.data.interest_tags.filter((t) =>
    other.data.interest_tags.some((o) => o.id === t.id),
  );
  return (
    <>
      <span className="orbit-pair" aria-hidden="true" data-following={following}>
        {[own.data, other.data].map((profile) => (
          <span key={profile.id}>
            <Avatar
              name={profile.display_name || profile.username}
              src={profile.avatar_url}
              size="sm"
              decorative
            />
          </span>
        ))}
        <i>{following ? '✓' : '✦'}</i>
      </span>
      <span>
        {tags.length
          ? 'You both like ' + tags.map((t) => t.name).join(', ')
          : 'No shared interests yet'}
      </span>
    </>
  );
}
export function CommonGround({
  name,
  following,
  rail = false,
}: {
  name: string;
  following: boolean;
  rail?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hover, notice] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = root.current?.closest<HTMLElement>('.aic-user-row');
    if (!rail || !row) return;
    let timer: number;
    function enter(e: PointerEvent) {
      if (e.pointerType === 'mouse') timer = window.setTimeout(() => notice(true), 440);
    }
    function leave() {
      clearTimeout(timer);
      notice(false);
    }
    row.addEventListener('pointerenter', enter);
    row.addEventListener('pointerleave', leave);
    return () => {
      clearTimeout(timer);
      row.removeEventListener('pointerenter', enter);
      row.removeEventListener('pointerleave', leave);
    };
  }, [rail]);
  return (
    <div
      className="common-ground"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          notice(false);
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-expanded={open || hover}
        onClick={() => {
          setOpen(!open);
          notice(false);
        }}
      >
        Shared interests
      </button>
      {(open || hover) && (
        <div className="orbit-info">
          <Orbits name={name} following={following} />
        </div>
      )}
    </div>
  );
}
