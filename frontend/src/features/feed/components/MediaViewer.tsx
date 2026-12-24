import { ImageCompare } from './ImageCompare';
import { useEffect, useId, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, Dialog } from '@/components/ui';
import type { MediaResponse } from '@/types/feed';
import { VideoPlayer } from './VideoPlayer';

export interface MediaViewerProps {
  media: MediaResponse[];
  /** Index to open at; `null` keeps the viewer closed. */
  openAt: number | null;
  onClose: () => void;
  ownerLabel: string;
}

/** Full-screen viewer for a post's files: ← and → move, Escape or the backdrop closes it. */
export function MediaViewer({ media, openAt, onClose, ownerLabel }: MediaViewerProps) {
  const titleId = useId();
  const images = media.filter((m) => m.kind === 'image');
  const [compare, setCompare] = useState(false);
  const [index, setIndex] = useState(openAt ?? 0);
  const [lastOpenAt, setLastOpenAt] = useState(openAt);
  if (lastOpenAt !== openAt) {
    setCompare(false);
    setLastOpenAt(openAt);
    setIndex(openAt ?? 0);
  }

  const count = media.length;
  const item = media[Math.min(index, count - 1)];

  useEffect(() => {
    if (openAt === null || compare) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('.aic-player')) {
        return; // the video player uses the arrows to seek
      }
      if (event.key === 'ArrowRight') {
        setIndex((value) => Math.min(count - 1, value + 1));
      } else if (event.key === 'ArrowLeft') {
        setIndex((value) => Math.max(0, value - 1));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openAt, count, compare]);

  const comparing = compare && images.length > 1;
  if (!item) {
    return null;
  }

  return (
    <Dialog
      isOpen={openAt !== null}
      onClose={onClose}
      labelledBy={titleId}
      tone="dark"
      className="aic-viewer"
    >
      <h2 id={titleId} className="visually-hidden">
        {item.kind === 'video' ? 'Video' : 'Image'} {index + 1} of {count} in {ownerLabel}
      </h2>
      <button type="button" className="aic-viewer-close" aria-label="Close" onClick={onClose}>
        <CloseIcon size={20} />
      </button>
      {images.length > 1 && (
        <button
          type="button"
          className="ab-trigger"
          aria-pressed={comparing}
          onClick={() => setCompare(!compare)}
        >
          {comparing ? 'Exit comparison' : 'Compare'}
        </button>
      )}
      {!comparing && count > 1 ? (
        <span className="aic-viewer-counter" aria-live="polite">
          {index + 1} / {count}
        </span>
      ) : null}

      {comparing ? (
        <ImageCompare images={images} initial={Math.max(0, images.indexOf(item))} />
      ) : (
        <div className="aic-viewer-stage" data-backdrop>
          {item.kind === 'video' ? (
            <VideoPlayer
              key={item.id}
              src={item.url}
              label={`Video in ${ownerLabel}`}
              autoPlay
              className="aic-viewer-video"
            />
          ) : (
            <img
              key={item.id}
              src={item.url}
              alt={`Image ${index + 1} of ${count} in ${ownerLabel}`}
            />
          )}
        </div>
      )}

      {!comparing && index > 0 ? (
        <button
          type="button"
          className="aic-viewer-nav is-prev"
          aria-label="Previous"
          onClick={() => setIndex(index - 1)}
        >
          <ChevronLeftIcon size={22} strokeWidth={2.25} />
        </button>
      ) : null}
      {!comparing && index < count - 1 ? (
        <button
          type="button"
          className="aic-viewer-nav is-next"
          aria-label="Next"
          onClick={() => setIndex(index + 1)}
        >
          <ChevronRightIcon size={22} strokeWidth={2.25} />
        </button>
      ) : null}
    </Dialog>
  );
}
