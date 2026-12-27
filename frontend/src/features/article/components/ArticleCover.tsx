import { useState } from 'react';
import { isAllowedImageUrl } from '@/components/ui';

export interface ArticleCoverProps {
  /** `cover_image_url` of an article summary: the first image in its text, or null. */
  url: string | null | undefined;
  className?: string;
}

/**
 * An article's cover. The picture lives on the author's own host, so it may be gone: then nothing
 * is shown and the row reads like one without a cover. Decorative, as the title sits next to it.
 */
export function ArticleCover({ url, className = '' }: ArticleCoverProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = isAllowedImageUrl(url);

  if (!src || failedUrl === src) {
    return null;
  }
  return (
    <span className={`aic-cover ${className}`.trim()}>
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(src)}
      />
    </span>
  );
}
