import { useState } from 'react';
import { sanitizeAvatarUrl } from '@shared/utils/avatarUrl';

export type AvatarSize = 'sm' | 'md' | 'lg';
/** Fill of the initials fallback: neutral wash, cobalt tint, or solid ink. */
export type AvatarTone = 'neutral' | 'accent' | 'ink';

export interface AvatarProps {
  src?: string | null;
  name?: string;
  initials?: string;
  alt?: string;
  /** sm 32px (nav, compact lists) · md 40px (posts, default) · lg 64px (profile header) */
  size?: AvatarSize;
  tone?: AvatarTone;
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
  tone = 'neutral',
  decorative = false,
  className,
}: AvatarProps) {
  const normalizedSrc = sanitizeAvatarUrl(src, { allowLocalPreview: true });
  const [prevSrc, setPrevSrc] = useState<string | null>(normalizedSrc);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (prevSrc !== normalizedSrc) {
    setPrevSrc(normalizedSrc);
    if (failedSrc !== null) {
      setFailedSrc(null);
    }
  }

  const shouldRenderImage = Boolean(normalizedSrc && normalizedSrc !== failedSrc);
  const resolvedInitials = computeInitials(name, initials);
  const resolvedLabel = alt ?? (name ? `${name} avatar` : `Avatar ${resolvedInitials}`);

  const classes = [
    'aic-avatar',
    `aic-avatar-${size}`,
    tone === 'neutral' ? '' : `aic-avatar-${tone}`,
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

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
