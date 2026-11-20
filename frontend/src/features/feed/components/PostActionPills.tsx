import { useState } from 'react';

export interface PostActionPillsProps {
  postUrl: string;
}

function Icon({ path }: { path: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const HEART = 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z';
const BUBBLE = 'M4 12a8 8 0 1 1 3.2 6.4L4 20l1-3.6A8 8 0 0 1 4 12z';
const SHARE = 'M12 3v12M7 8l5-5 5 5M5 14v6h14v-6';

/**
 * Like / Comments / Share row. Likes and comments arrive with WBS-5.3 (part 2), so those two
 * stay disabled placeholders; Share copies the post link.
 */
export function PostActionPills({ postUrl }: PostActionPillsProps) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');

  const share = async () => {
    const absolute =
      typeof window !== 'undefined' ? new URL(postUrl, window.location.origin).toString() : postUrl;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
    window.setTimeout(() => setCopied('idle'), 2500);
  };

  return (
    <div className="aic-pill-row">
      <button type="button" className="aic-pill" disabled title="Likes arrive in the next release">
        <Icon path={HEART} />
        Like
      </button>
      <button
        type="button"
        className="aic-pill"
        disabled
        title="Comments arrive in the next release"
      >
        <Icon path={BUBBLE} />
        Comments
      </button>
      <button type="button" className="aic-pill" onClick={() => void share()}>
        <Icon path={SHARE} />
        Share
      </button>
      <span className="aic-pill-status" role="status" aria-live="polite">
        {copied === 'copied' ? 'Link copied' : copied === 'failed' ? 'Copy failed' : ''}
      </span>
    </div>
  );
}
