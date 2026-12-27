import { useState } from 'react';
import { CheckIcon, ConfirmModal } from '@/components/ui';
import { Problem } from '../components';
import { pathFor, useCommunityAction, write, type Community } from '../api/community';

export interface JoinButtonProps {
  community: Community;
  /** On the community's own page Join is the main action and says what it gives you. */
  primary?: boolean;
}

/**
 * Join / Joined, with the look and the flow of Follow / Following: the label only says what is
 * true, and Joined opens the dialog that offers to leave.
 */
export function JoinButton({ community, primary = false }: JoinButtonProps) {
  const { id, name, joined_by_me: joined } = community;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clicked, setClicked] = useState(false);
  const action = useCommunityAction();
  const membership = `${pathFor(id)}/members/me`;

  const run = (method: 'PUT' | 'DELETE') => {
    setClicked(true);
    action.mutate(() => write(membership, method), { onSettled: () => setConfirmOpen(false) });
  };

  const look = joined ? 'aic-follow-btn-following' : 'btn-primary';
  return (
    <div className="aic-join">
      <button
        type="button"
        className={`btn ${primary && !joined ? 'aic-join-main' : 'btn-sm aic-follow-btn'} ${look} ${clicked ? 'is-animated' : ''}`.trim()}
        aria-label={joined ? `Joined ${name}` : primary ? undefined : `Join ${name}`}
        aria-haspopup={joined ? 'dialog' : undefined}
        aria-busy={action.isPending || undefined}
        onClick={() => {
          if (action.isPending) return;
          if (joined) setConfirmOpen(true);
          else run('PUT');
        }}
      >
        <span key={joined ? 'joined' : 'join'} className="aic-follow-label">
          {joined ? <CheckIcon strokeWidth={2.5} /> : null}
          {joined ? 'Joined' : primary ? 'Join to post here' : 'Join'}
        </span>
      </button>
      <Problem error={action.error} />
      <ConfirmModal
        isOpen={confirmOpen}
        title={`Leave ${name}?`}
        description="You can still read its posts, and join again at any time to write one."
        confirmLabel="Leave"
        isConfirming={action.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => run('DELETE')}
      />
    </div>
  );
}
