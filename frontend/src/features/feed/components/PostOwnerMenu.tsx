import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { EditIcon, LinkIcon, MoreIcon, TrashIcon } from '@/components/ui';
import { useDismiss } from '@shared/hooks/useDismiss';
import { postPath } from '../utils/postFormat';

export interface PostOwnerMenuProps {
  postId: string;
  onDelete: () => void;
}

/**
 * The author's ··· menu on a post, as on X and Reddit: one round button, no separate Edit pill.
 * Edit post, Copy link, Delete post. Closes on an outside click and on Escape.
 */
export function PostOwnerMenu({ postId, onDelete }: PostOwnerMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);

  const copyLink = async () => {
    const url = new URL(postPath(postId), window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked (insecure origin, denied permission); the menu just closes.
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className="aic-menu" ref={rootRef} data-no-open>
      <button
        ref={triggerRef}
        type="button"
        className={`aic-icon-button ${open ? 'is-open' : ''}`.trim()}
        aria-label="More actions for this post"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreIcon size={18} strokeWidth={2.75} />
      </button>
      <span className="visually-hidden" role="status" aria-live="polite">
        {copied ? 'Link copied' : ''}
      </span>
      {open ? (
        <div className="aic-menu-list" role="menu">
          <Link role="menuitem" to={`${postPath(postId)}/edit`} className="aic-menu-item">
            <EditIcon />
            Edit post
          </Link>
          <button
            type="button"
            role="menuitem"
            className="aic-menu-item"
            onClick={() => void copyLink()}
          >
            <LinkIcon />
            Copy link
          </button>
          <button
            type="button"
            role="menuitem"
            className="aic-menu-item aic-menu-item-danger"
            onClick={() => {
              // Return focus to the persistent trigger before opening ConfirmModal so Cancel/Escape
              // restores focus to a connected element rather than dropping it to document.body.
              setOpen(false);
              triggerRef.current?.focus();
              onDelete();
            }}
          >
            <TrashIcon />
            Delete post
          </button>
        </div>
      ) : null}
    </div>
  );
}
