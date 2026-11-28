import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { postPath } from '../utils/postFormat';

export interface PostOwnerMenuProps {
  postId: string;
  onDelete: () => void;
}

function EditIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 20h4L19 9l-4-4L4 16z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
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
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
          fill="currentColor"
        >
          <circle cx="5" cy="12" r="1.7" />
          <circle cx="12" cy="12" r="1.7" />
          <circle cx="19" cy="12" r="1.7" />
        </svg>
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
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
            Delete post
          </button>
        </div>
      ) : null}
    </div>
  );
}
