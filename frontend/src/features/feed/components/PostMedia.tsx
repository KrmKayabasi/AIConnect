import { useRef, useState } from 'react';
import { AlertIcon, PlayIcon } from '@/components/ui';
import type { MediaResponse } from '@/types/feed';
import { MediaViewer } from './MediaViewer';
import { VideoPlayer } from './VideoPlayer';

export interface PostMediaProps {
  media: MediaResponse[];
  /** Used to build each file's text alternative, e.g. "Mira Chen's post". */
  ownerLabel: string;
  /**
   * Presigned URLs expire. Called once when a file fails to load so the parent can fetch the
   * post again and pass fresh URLs; a second failure shows a Reload tile instead.
   */
  onExpired?: () => Promise<unknown> | void;
  size?: 'detail' | 'card';
}

/**
 * A post's files, laid out the way X does so charts are never cut off:
 * one image keeps its own shape (a tall one is shown whole over a blurred copy, like Reddit);
 * two to four files share a 16:9 grid; a video on its own gets the player. Any tile opens the
 * full-screen viewer. A post can mix images with one video.
 */
export function PostMedia({ media, ownerLabel, onExpired, size = 'card' }: PostMediaProps) {
  const [status, setStatus] = useState<'ok' | 'refreshing' | 'failed'>('ok');
  const [failedKind, setFailedKind] = useState<MediaResponse['kind']>('image');
  const [viewerAt, setViewerAt] = useState<number | null>(null);
  const refreshedOnce = useRef(false);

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

  const handleError = (kind: MediaResponse['kind']) => {
    if (status === 'refreshing') {
      return;
    }
    setFailedKind(kind);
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
        <span>{failedKind === 'video' ? "Video couldn't load" : "Image couldn't load"}</span>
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

  const count = media.length;
  const viewer = (
    <MediaViewer
      media={media}
      openAt={viewerAt}
      onClose={() => setViewerAt(null)}
      ownerLabel={ownerLabel}
    />
  );

  if (count === 1 && media[0].kind === 'video') {
    return (
      <div className={`${classes} aic-media-video`}>
        <VideoPlayer
          src={media[0].url}
          label={`Video in ${ownerLabel}`}
          onLoaded={handleLoad}
          onError={() => handleError('video')}
        />
      </div>
    );
  }

  if (count === 1) {
    const image = media[0];
    const src = image.preview_url ?? image.url;
    return (
      <>
        <button
          type="button"
          className={`${classes} aic-media-single`}
          aria-label={`Open image in ${ownerLabel}`}
          onClick={() => setViewerAt(0)}
          data-no-open
        >
          <img className="aic-media-backdrop" src={src} alt="" aria-hidden="true" loading="lazy" />
          <img
            className="aic-media-image"
            src={src}
            alt={`Image 1 of 1 in ${ownerLabel}`}
            loading="lazy"
            onLoad={handleLoad}
            onError={() => handleError('image')}
          />
        </button>
        {viewer}
      </>
    );
  }

  return (
    <>
      <div
        className={`${classes} aic-media-grid is-${count}`}
        role="group"
        aria-label={`${count} files in ${ownerLabel}`}
      >
        {media.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className="aic-media-tile"
            aria-label={`Open ${item.kind} ${index + 1} of ${count}`}
            onClick={() => setViewerAt(index)}
            data-no-open
          >
            {item.kind === 'video' ? (
              <>
                <video
                  src={`${item.url}#t=0.1`}
                  preload="metadata"
                  muted
                  playsInline
                  tabIndex={-1}
                  aria-hidden="true"
                  onLoadedData={handleLoad}
                  onError={() => handleError(item.kind)}
                />
                <span className="aic-media-play" aria-hidden="true">
                  <PlayIcon size={16} filled />
                </span>
              </>
            ) : (
              <img
                src={item.preview_url ?? item.url}
                alt={`Image ${index + 1} of ${count} in ${ownerLabel}`}
                loading="lazy"
                onLoad={handleLoad}
                onError={() => handleError(item.kind)}
              />
            )}
          </button>
        ))}
      </div>
      {viewer}
    </>
  );
}
