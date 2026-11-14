import type { SVGProps } from 'react';

// Small stroke icon set shared by the base components. 24px grid, 1.75 stroke,
// `currentColor`, so the parent controls color through CSS.
export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  size?: number;
  filled?: boolean;
};

function baseProps({ size = 18, filled = false, ...rest }: IconProps): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: filled ? 'currentColor' : 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
    ...rest,
  };
}

export function ReplyIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 12a8 8 0 1 1 3.2 6.4L4 20l1-3.6A8 8 0 0 1 4 12z" />
    </svg>
  );
}

export function RepostIcon(props: IconProps) {
  return (
    <svg {...baseProps({ ...props, filled: false })}>
      <path d="M7 4L4 7l3 3M4 7h12a4 4 0 0 1 4 4M17 20l3-3-3-3M20 17H8a4 4 0 0 1-4-4" />
    </svg>
  );
}

export function HeartIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />
    </svg>
  );
}

export function ViewsIcon(props: IconProps) {
  return (
    <svg {...baseProps({ ...props, filled: false })}>
      <path d="M5 20V13M12 20V5M19 20v-9" />
    </svg>
  );
}

export function BookmarkIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M7 4h10v16l-5-4-5 4z" />
    </svg>
  );
}

export function MoreIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
      focusable={false}
      {...rest}
    >
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

export function SparkleIcon({ size = 14, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
      focusable={false}
      {...rest}
    >
      <path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2z" />
    </svg>
  );
}

export function InfoIcon({ size = 16, ...rest }: IconProps) {
  return (
    <svg {...baseProps({ size, ...rest, filled: false })}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}
