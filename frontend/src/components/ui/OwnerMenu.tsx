import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDismiss } from '@shared/hooks/useDismiss';
import { EditIcon, LinkIcon, MoreIcon, TrashIcon } from './icons';

export interface OwnerMenuProps {
  /** The trigger's accessible name, e.g. "More actions for this post". */
  label: string;
  /** What the menu acts on, as its items say it: "post", "article". */
  noun: string;
  /** App path of the item, for Copy link. */
  path: string;
  /** App path of its edit page; left out when it cannot be edited here. */
  editPath?: string;
  onDelete: () => void;
}

/**
 * The author's ··· menu on a post or an article, as on X and Reddit: one round button, no
 * separate Edit and Delete pills. Edit, Copy link, Delete. Closes on an outside click and on
 * Escape, and returns focus to the button.
 */
export function OwnerMenu({ label, noun, path, editPath, onDelete }: OwnerMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);

  const copyLink = async () => {
    const url = new URL(path, window.location.origin).toString();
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
        aria-label={label}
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
          {editPath ? (
            <Link role="menuitem" to={editPath} className="aic-menu-item">
              <EditIcon />
              Edit {noun}
            </Link>
          ) : null}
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
              // Return focus to the persistent trigger before the confirm dialog opens, so
              // Cancel and Escape give focus back to a connected element.
              setOpen(false);
              triggerRef.current?.focus();
              onDelete();
            }}
          >
            <TrashIcon />
            Delete {noun}
          </button>
        </div>
      ) : null}
    </div>
  );
}
