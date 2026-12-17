import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { EditIcon, MoreIcon, TrashIcon } from '@/components/ui';
import { postPath } from '../utils/postFormat';

export interface PostOwnerMenuProps {
  postId: string;
  onDelete: () => void;
}

/** Owner menu: Edit and Delete. Closes on outside click and Escape. */
export function PostOwnerMenu({ postId, onDelete }: PostOwnerMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') {
          return;
        }
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (rootRef.current?.contains(event.target as Node)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="aic-menu" ref={rootRef}>
      <Link to={`${postPath(postId)}/edit`} className="aic-pill aic-pill-sm">
        <EditIcon />
        Edit
      </Link>
      <button
        ref={triggerRef}
        type="button"
        className="aic-icon-pill"
        aria-label="More actions for this post"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreIcon size={16} strokeWidth={2.5} />
      </button>
      {open ? (
        <div className="aic-menu-list" role="menu">
          <Link role="menuitem" to={`${postPath(postId)}/edit`} className="aic-menu-item">
            <EditIcon />
            Edit post
          </Link>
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
