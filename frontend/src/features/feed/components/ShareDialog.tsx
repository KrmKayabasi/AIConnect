import { useId, useRef, useState, type ReactNode } from 'react';
import { CheckIcon, CloseIcon, CopyIcon, Dialog, LinkIcon, MailIcon } from '@/components/ui';

export interface ShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** App path of the item, e.g. `/posts/123`. */
  path: string;
  /** Short text that goes with the link on X, LinkedIn, Reddit and WhatsApp. */
  text?: string;
  /** What is shared, as the title and the link field say it. */
  noun?: 'post' | 'article' | 'issue';
}

interface Target {
  name: string;
  mark: ReactNode;
  className: string;
  href: (url: string, text: string) => string;
}

const enc = encodeURIComponent;

// Plain share URLs: no SDKs, nothing loaded until the person picks one.
const TARGETS: Target[] = [
  {
    name: 'X',
    mark: <span aria-hidden="true">X</span>,
    className: 'is-x',
    href: (url, text) => `https://x.com/intent/post?url=${enc(url)}&text=${enc(text)}`,
  },
  {
    name: 'LinkedIn',
    mark: <span aria-hidden="true">in</span>,
    className: 'is-linkedin',
    href: (url) => `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`,
  },
  {
    name: 'Reddit',
    mark: <span aria-hidden="true">r/</span>,
    className: 'is-reddit',
    href: (url, text) => `https://www.reddit.com/submit?url=${enc(url)}&title=${enc(text)}`,
  },
  {
    name: 'WhatsApp',
    mark: <span aria-hidden="true">W</span>,
    className: 'is-whatsapp',
    href: (url, text) => `https://wa.me/?text=${enc(`${text} ${url}`.trim())}`,
  },
  {
    name: 'Email',
    mark: <MailIcon size={20} />,
    className: 'is-email',
    href: (url, text) => `mailto:?subject=${enc(text || 'A post on AI Connect')}&body=${enc(url)}`,
  },
];

/** Share sheet like YouTube's: one row of destinations and the link with a Copy button. */
export function ShareDialog({ isOpen, onClose, path, text = '', noun = 'post' }: ShareDialogProps) {
  const titleId = useId();
  const copyRef = useRef<HTMLButtonElement>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const url =
    typeof window !== 'undefined' ? new URL(path, window.location.origin).toString() : path;
  const shareText = text.length > 120 ? `${text.slice(0, 117)}…` : text;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    window.setTimeout(() => setCopyState('idle'), 2500);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      className="aic-modal-dialog aic-share-dialog"
      initialFocusRef={copyRef}
    >
      <div className="aic-share-head">
        <h2 id={titleId} className="aic-share-title">
          Share {noun}
        </h2>
        <button type="button" className="aic-icon-button" aria-label="Close" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
      </div>

      <ul className="aic-share-targets">
        {TARGETS.map((target) => (
          <li key={target.name}>
            <a
              href={target.href(url, shareText)}
              target={target.name === 'Email' ? undefined : '_blank'}
              rel="noopener noreferrer"
              className="aic-share-target"
            >
              <span className={`aic-share-mark ${target.className}`}>{target.mark}</span>
              {target.name}
            </a>
          </li>
        ))}
      </ul>

      <div className="aic-share-link">
        <LinkIcon size={16} />
        <input
          type="text"
          readOnly
          value={url}
          aria-label={`${noun[0]!.toUpperCase()}${noun.slice(1)} link`}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          ref={copyRef}
          type="button"
          className={`aic-share-copy ${copyState === 'copied' ? 'is-copied' : ''}`.trim()}
          onClick={() => void copy()}
        >
          {copyState === 'copied' ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
          {copyState === 'copied' ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="aic-share-status" role="status" aria-live="polite">
        {copyState === 'failed' ? 'Copy did not work. Select the link and copy it.' : ''}
      </p>
    </Dialog>
  );
}
