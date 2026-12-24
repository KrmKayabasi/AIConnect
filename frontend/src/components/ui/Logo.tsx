export interface LogoProps {
  /** `full` shows "AI Connect."; `mark` only the short "AI." form. */
  variant?: 'full' | 'mark';
  /** Height of the row the logo sits in, in px (the letters scale with it). */
  size?: number;
  className?: string;
}

// Outlines of Geist ExtraBold (SIL OFL) with -0.03em tracking, so the logo needs no webfont.
const WORDMARKS = {
  full: {
    viewBox: '0 -73 551 75',
    ink: 'M2.6 0L20.4 0L25-13.4L51.5-13.4L56.1 0L74 0L48.4-71L28.2-71ZM29.8-27.3L38.3-52.2L46.8-27.3ZM80.4-71L80.4 0L97.9 0L97.9-71ZM191.2-26.3L173-26.9C171.6-17.8 166.7-12.7 159.2-12.7C147.9-12.7 142.5-22.2 142.5-35.4C142.5-48.7 147.9-58.3 159.2-58.3C166.3-58.3 171.3-53.5 172.9-45L191-45.7C187.9-63 176.3-72.6 159.6-72.6C138.3-72.6 124.6-56.6 124.6-35.4C124.6-14.2 138.4 1.6 159.6 1.6C176.7 1.6 188.2-8.4 191.2-26.3ZM223.3 1.2C240.3 1.2 251.5-9.8 251.5-26.5C251.5-43.2 240.3-54.2 223.3-54.2C206.3-54.2 195.1-43.2 195.1-26.5C195.1-9.8 206.3 1.2 223.3 1.2ZM212.8-26.5C212.8-36 216.6-41.4 223.3-41.4C230-41.4 233.8-36 233.8-26.5C233.8-17 230-11.6 223.3-11.6C216.6-11.6 212.8-17 212.8-26.5ZM257.1-53L257.1 0L274.3 0L274.3-28.3C274.3-36.3 277-40.8 282.6-40.8C288.4-40.8 289.7-36.3 289.7-28.3L289.7 0L307 0L307-34.1C307-46.7 300-54.2 288.7-54.2C281.7-54.2 275.9-51.7 273-44.7L272.5-53ZM314.8-53L314.8 0L332.0 0L332.0-28.3C332.0-36.3 334.7-40.8 340.3-40.8C346.1-40.8 347.4-36.3 347.4-28.3L347.4 0L364.7 0L364.7-34.1C364.7-46.7 357.7-54.2 346.4-54.2C339.4-54.2 333.6-51.7 330.7-44.7L330.2-53ZM370.2-26.5C370.2-9.8 381.4 1.2 398.4 1.2C411.2 1.2 421.3-5.3 424.6-15.6L407.3-16.8C405.9-13.3 402.3-11 398.4-11C392.4-11 388.6-15.3 388.2-22.1L425.3-22.1L425.3-24.6C425.6-43.3 414.1-54.2 398.4-54.2C381.4-54.2 370.2-43.2 370.2-26.5ZM388.3-31.8C388.9-38.1 392.7-42 398.4-42C403.3-42 407.3-38.9 408.0-31.8ZM467.2-31.8L484.9-32.6C483.5-46 472.5-54.2 457.8-54.2C440.8-54.2 429.6-43.2 429.6-26.5C429.6-9.8 440.8 1.2 457.8 1.2C472.9 1.2 483.8-7.3 485.2-20.9L467.5-21.5C466.7-14.8 463.0-11.6 457.8-11.6C451.1-11.6 447.3-17 447.3-26.5C447.3-36 451.1-41.4 457.8-41.4C462.7-41.4 466.4-38.1 467.2-31.8ZM494.9-65.1L494.9-53L486.0-53L486.0-40.6L494.9-40.6L494.9-18.4C494.9-6 501.2 0 513.6 0L526.2 0L526.2-12.5L517.8-12.5C514.2-12.5 512.1-14.7 512.1-18.4L512.1-40.6L526.0-40.6L526.0-53L512.1-53L512.1-65.1Z',
    dot: 'M532.6-16.1L532.6 0L550.4 0L550.4-16.1Z',
  },
  mark: {
    viewBox: '2 -73 122 75',
    ink: 'M2.6 0L20.4 0L25-13.4L51.5-13.4L56.1 0L74 0L48.4-71L28.2-71ZM29.8-27.3L38.3-52.2L46.8-27.3ZM80.4-71L80.4 0L97.9 0L97.9-71Z',
    dot: 'M105.3-16.1L105.3 0L123.1 0L123.1-16.1Z',
  },
};

/** Cap height relative to `size`. */
const HEIGHT_RATIO = 0.55;

function Wordmark({ variant, size }: { variant: keyof typeof WORDMARKS; size: number }) {
  const { viewBox, ink, dot } = WORDMARKS[variant];
  const [, , width, height] = viewBox.split(' ').map(Number);
  const renderedHeight = size * HEIGHT_RATIO;

  return (
    <svg
      className={`aic-logo-${variant}`}
      width={((renderedHeight * width) / height).toFixed(2)}
      height={renderedHeight.toFixed(2)}
      viewBox={viewBox}
      aria-hidden="true"
      focusable="false"
    >
      <path d={ink} fill="var(--aic-text, #0e0e10)" />
      <path d={dot} fill="var(--aic-accent, #2a3fe5)" />
    </svg>
  );
}

/** AI Connect logo: the name set in type, closed by a cobalt full stop. */
export function Logo({ variant = 'full', size = 32, className }: LogoProps) {
  return (
    <span
      className={['aic-logo', className].filter(Boolean).join(' ')}
      role="img"
      aria-label="AI Connect"
    >
      {variant === 'full' && <Wordmark variant="full" size={size} />}
      {/* Inside the topbar, CSS swaps to the short form on narrow phones. */}
      <Wordmark variant="mark" size={size} />
    </span>
  );
}
