import { useState } from 'react';
import { ConfirmModal } from '@/components/ui';
import type { FollowToggleState } from '../hooks/useFollowToggle';

export interface FollowButtonProps {
  follow: FollowToggleState;
  size?: 'sm' | 'md';
  /** Stretch to the container width (profile card, mobile header). */
  block?: boolean;
  /** Where the failure message goes; `inline` sits under the button, `none` lets the parent show it. */
  errorPlacement?: 'inline' | 'none';
  className?: string;
}

function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M5 12.5l4.5 4.5L19 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Follow / Following toggle (wireframe 04, FR-15). Following asks for confirmation before
 * unfollowing; the label swap on hover is visual only, so the accessible name stays stable.
 */
export function FollowButton({
  follow,
  size = 'md',
  block = false,
  errorPlacement = 'inline',
  className,
}: FollowButtonProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { followed, pending, displayName } = follow;

  const classes = [
    'btn',
    'aic-follow-btn',
    followed ? 'aic-follow-btn-following' : 'btn-primary',
    size === 'sm' ? 'btn-sm' : '',
    block ? 'w-100' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleClick = () => {
    if (pending) {
      return;
    }
    if (followed) {
      setConfirmOpen(true);
      return;
    }
    void follow.setFollowed(true);
  };

  return (
    <div className={`aic-follow ${block ? 'd-block' : 'd-inline-block'} ${className ?? ''}`.trim()}>
      <button
        type="button"
        className={classes}
        aria-pressed={followed}
        aria-busy={pending || undefined}
        aria-label={followed ? `Following ${displayName}` : `Follow ${displayName}`}
        onClick={handleClick}
      >
        {followed ? (
          <>
            <span className="aic-follow-label">
              <CheckIcon />
              Following
            </span>
            <span className="aic-follow-label-hover" aria-hidden="true">
              Unfollow
            </span>
          </>
        ) : (
          <span className="aic-follow-label">
            <PlusIcon />
            Follow
          </span>
        )}
      </button>

      {errorPlacement === 'inline' && follow.error ? (
        <div className="aic-follow-error" role="alert">
          <span>{follow.error}</span>
          <button type="button" className="btn btn-link btn-sm p-0" onClick={follow.retry}>
            Retry
          </button>
        </div>
      ) : null}

      <ConfirmModal
        isOpen={confirmOpen}
        title={`Unfollow ${displayName}?`}
        description="Their posts will no longer appear in your home feed. You can follow again at any time."
        confirmLabel="Unfollow"
        variant="danger"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void follow.setFollowed(false);
        }}
      />
    </div>
  );
}
