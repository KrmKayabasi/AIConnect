import { useState } from 'react';

export type AvatarSize = 'sm' | 'md' | 'lg';

export interface AvatarProps {
  src?: string | null;
  name?: string;
  initials?: string;
  alt?: string;
  size?: AvatarSize;
  decorative?: boolean;
  className?: string;
}

function computeInitials(name?: string, explicitInitials?: string): string {
  const trimmedInitials = explicitInitials?.trim();
  if (trimmedInitials) {
    return trimmedInitials.slice(0, 2).toUpperCase();
  }

  const cleanedName = name?.trim().replace(/^@+/, '');
  if (!cleanedName) {
    return '?';
  }

  const parts = cleanedName.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0]?.[0] ?? '';
    const last = parts[parts.length - 1]?.[0] ?? '';
    return `${first}${last}`.toUpperCase();
  }

  return cleanedName.slice(0, 2).toUpperCase();
}

export function Avatar({
  src,
  name,
  initials,
  alt,
  size = 'md',
  decorative = false,
  className,
}: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const normalizedSrc = src?.trim() ? src.trim() : null;
  const shouldRenderImage = Boolean(normalizedSrc && normalizedSrc !== failedSrc);
  const resolvedInitials = computeInitials(name, initials);
  const resolvedLabel = alt ?? (name ? `${name} avatar` : `Avatar ${resolvedInitials}`);

  const classes = ['aic-avatar', `aic-avatar-${size}`, className ?? ''].filter(Boolean).join(' ');

  if (shouldRenderImage && normalizedSrc) {
    return (
      <span className={classes} aria-hidden={decorative || undefined}>
        <img
          src={normalizedSrc}
          alt={decorative ? '' : resolvedLabel}
          className="aic-avatar-img"
          onError={() => setFailedSrc(normalizedSrc)}
        />
      </span>
    );
  }

  return (
    <span
      className={classes}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : resolvedLabel}
      aria-hidden={decorative || undefined}
    >
      {resolvedInitials}
    </span>
  );
}
