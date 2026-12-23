export interface LogoProps {
  /** `full` shows the mark and the wordmark; `mark` only the square glyph. */
  variant?: 'full' | 'mark';
  /** Mark size in px (the wordmark scales with it). */
  size?: number;
  className?: string;
}

/**
 * AI Connect logo: an "A" drawn as two strokes meeting at a point, with a node where the
 * crossbar would be (the connection). Cobalt square, white glyph; the wordmark is ink.
 */
export function Logo({ variant = 'full', size = 32, className }: LogoProps) {
  const mark = (
    <svg
      className="aic-logo-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="9" fill="var(--aic-accent, #2a3fe5)" />
      <path
        d="M10 22.25 16 10l6 12.25"
        fill="none"
        stroke="#fff"
        strokeWidth="2.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="18.5" r="2.5" fill="#fff" />
    </svg>
  );

  if (variant === 'mark') {
    return <span className={['aic-logo', className].filter(Boolean).join(' ')}>{mark}</span>;
  }

  return (
    <span
      className={['aic-logo', className].filter(Boolean).join(' ')}
      style={{ fontSize: `${(size * 0.6).toFixed(2)}px` }}
    >
      {mark}
      <span className="aic-logo-wordmark">ai connect</span>
    </span>
  );
}
