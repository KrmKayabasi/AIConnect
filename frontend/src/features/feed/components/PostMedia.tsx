import { useEffect, useRef, useState } from 'react';
import { AlertIcon, ChevronLeftIcon, ChevronRightIcon } from '@/components/ui';
import type { MediaResponse } from '@/types/feed';

export interface PostMediaProps {
  media: MediaResponse[];
  /** Used to build each image's text alternative, e.g. "Mira Chen's post". */
  ownerLabel: string;
  /**
   * Presigned URLs expire. Called once when an image fails to load so the parent can fetch the
   * post again and pass fresh URLs; a second failure shows a Reload tile instead.
   */
  onExpired?: () => Promise<unknown> | void;
  size?: 'detail' | 'card';
}

/** Images as a swipeable gallery with a counter, or one video with native player controls. */
export function PostMedia({ media, ownerLabel, onExpired, size = 'card' }: PostMediaProps) {
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<'ok' | 'refreshing' | 'failed'>('ok');
  const refreshedOnce = useRef(false);

  useEffect(() => {
    if (index > media.length - 1) {
      setIndex(0);
    }
  }, [index, media.length]);

  if (media.length === 0) {
    return null;
  }

  const refresh = async () => {
    if (!onExpired) {
      setStatus('failed');
      return;
    }
    setStatus('refreshing');
    try {
      await onExpired();
      // Render the (possibly fresh) URLs again; a second failure lands on the Reload tile.
      setStatus('ok');
    } catch {
      setStatus('failed');
    }
  };

  const handleError = () => {
    if (status === 'refreshing') {
      return;
    }
    if (!refreshedOnce.current) {
      refreshedOnce.current = true;
      void refresh();
      return;
    }
    setStatus('failed');
  };

  // A successful load after a refresh means the fresh URLs work; arm the one-time refresh again
  // so a later expiry (e.g. after the page sits open) is retried too.
  const handleLoad = () => {
    refreshedOnce.current = false;
  };

  const classes = `aic-media aic-media-${size}`;

  if (status === 'refreshing') {
    return (
      <div className={`${classes} aic-media-state`} role="status" aria-live="polite">
        <span className="spinner-border spinner-border-sm text-primary" aria-hidden="true" />
        <span className="visually-hidden">Refreshing media…</span>
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <div className={`${classes} aic-media-state`} role="group" aria-label="Media unavailable">
        <AlertIcon />
        <span>{media[0]?.kind === 'video' ? "Video couldn't load" : "Image couldn't load"}</span>
        <button
          type="button"
          className="btn btn-link btn-sm p-0 fw-semibold"
          onClick={() => void refresh()}
        >
          Reload
        </button>
      </div>
    );
  }

  const video = media.find((item) => item.kind === 'video');
  if (video) {
    return (
      <div className={`${classes} aic-media-video`}>
        <video
          src={video.url}
          controls
          preload="metadata"
          playsInline
          aria-label={`Video in ${ownerLabel}`}
          onLoadedData={handleLoad}
          onError={handleError}
        />
      </div>
    );
  }

  const images = media.filter((item) => item.kind === 'image');
  const current = images[Math.min(index, images.length - 1)];
  const count = images.length;

  return (
    <div
      className={`${classes} aic-media-gallery`}
      role="group"
      aria-roledescription="carousel"
      aria-label={`${count === 1 ? 'Image' : `${count} images`} in ${ownerLabel}`}
    >
      <img
        key={current.id}
        src={current.url}
        alt={`Image ${index + 1} of ${count} in ${ownerLabel}`}
        loading="lazy"
        onLoad={handleLoad}
        onError={handleError}
      />

      {count > 1 ? (
        <>
          <span className="aic-media-counter" aria-live="polite">
            {index + 1} / {count}
          </span>
          {index > 0 ? (
            <button
              type="button"
              className="aic-media-nav aic-media-nav-prev"
              aria-label="Previous image"
              onClick={() => setIndex(index - 1)}
            >
              <ChevronLeftIcon strokeWidth={2.25} />
            </button>
          ) : null}
          {index < count - 1 ? (
            <button
              type="button"
              className="aic-media-nav aic-media-nav-next"
              aria-label="Next image"
              onClick={() => setIndex(index + 1)}
            >
              <ChevronRightIcon strokeWidth={2.25} />
            </button>
          ) : null}
          <div className="aic-media-dots">
            {images.map((image, dotIndex) => (
              <button
                key={image.id}
                type="button"
                className={`aic-media-dot ${dotIndex === index ? 'is-active' : ''}`.trim()}
                aria-label={`Show image ${dotIndex + 1}`}
                aria-current={dotIndex === index || undefined}
                onClick={() => setIndex(dotIndex)}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
