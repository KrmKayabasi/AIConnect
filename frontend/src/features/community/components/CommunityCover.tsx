import { Island } from './Island';
import { Landscape } from '@/components/studio/Landscape';
import { sceneFor } from '@/components/studio/studio';
import { useState, type ReactNode } from 'react';
import { isAllowedImageUrl } from '@/components/ui';

export interface CommunityCoverProps {
  name: string;
  joined?: boolean;
  url: string | null | undefined;
  className?: string;
  /** The first covers on a page are in view at once. */
  eager?: boolean;
  /** Controls on top of the cover. */
  children?: ReactNode;
}

function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toLocaleUpperCase('en'));
  return letters.join('') || '?';
}

/** A signed link differs on every request, but its path names the picture. */
const pictureOf = (src: string) => src.split('?')[0];

/**
 * A community's cover, or its initials when it has none or the picture does not load. Joining
 * refetches the lists, so the first link of a picture is kept: a new one would load it again.
 * Decorative, as the name sits next to it.
 */
export function CommunityCover({
  name,
  joined,
  url,
  className = '',
  eager = false,
  children,
}: CommunityCoverProps) {
  const latest = isAllowedImageUrl(url) || (url?.startsWith('blob:') ? url : '');
  const [src, setSrc] = useState(latest);
  const [failed, setFailed] = useState<string | null>(null);
  if (pictureOf(src) !== pictureOf(latest) || (src === failed && src !== latest)) {
    setSrc(latest);
  }

  return (
    <div className={`aic-cover aic-community-cover ${className}`.trim()}>
      {src && src !== failed ? (
        <img
          src={src}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(src)}
        />
      ) : (
        <>
          <Landscape scene={sceneFor(name)} />
          <Island name={name} joined={joined} />
          <span className="aic-community-initials" aria-hidden="true">
            {initialsOf(name)}
          </span>
        </>
      )}
      {children}
    </div>
  );
}
