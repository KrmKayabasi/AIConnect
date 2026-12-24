import { canMove } from '@/components/motion/journeys';
import { useLayoutEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { formatBytes } from '@/config/posts';
import type { MediaResponse } from '@/types/feed';
import type { DraftMedia } from '../hooks/useMediaUploads';
import { CloseIcon, LockIcon, PlusIcon, VideoIcon } from '@/components/ui';

function Preview({ item }: { item: DraftMedia }) {
  if (item.kind === 'video') {
    return (
      <div className="aic-tile-video">
        <VideoIcon size={22} />
        <span className="text-truncate">{item.file.name}</span>
      </div>
    );
  }
  const src = item.media?.url ?? item.previewUrl;
  return src ? (
    <img draggable={false} src={src} alt={`Preview of ${item.file.name}`} />
  ) : (
    <span className="aic-tile-name">{item.file.name}</span>
  );
}

export interface MediaStripProps {
  items: DraftMedia[];
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onRemove: (localId: string) => void;
  onMove?: (id: string, to: number) => void;
  /** Shows the dashed "Add" tile when more files can be added. */
  addTile?: {
    label: string;
    accept: string;
    multiple: boolean;
    onFiles: (files: File[]) => void;
  } | null;
}

/** Draft media tiles: preview with remove, upload progress with cancel, failure with retry/remove. */
export function MediaStrip({
  items,
  onCancel,
  onRetry,
  onRemove,
  onMove,
  addTile,
}: MediaStripProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const strip = useRef<HTMLUListElement>(null);
  const positions = useRef<Map<Element, DOMRect> | null>(null);
  function move(localId: string, to: number) {
    if (!onMove || !localId) return;
    if (strip.current && canMove()) {
      positions.current = new Map(
        Array.from(strip.current.children, (tile) => [tile, tile.getBoundingClientRect()]),
      );
    }
    onMove(localId, to);
  }
  useLayoutEffect(() => {
    const old = positions.current;
    if (!old) return;
    positions.current = null;
    old.forEach((before, tile) => {
      if (!tile.isConnected) return;
      const after = tile.getBoundingClientRect();
      const dx = before.x - after.x,
        dy = before.y - after.y;
      if (Math.hypot(dx, dy) < 2) return;
      tile.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0 0' }], {
        duration: 370,
        easing: 'cubic-bezier(.18,.84,.27,1)',
      });
    });
  }, [items]);
  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) {
      addTile?.onFiles(files);
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) {
      addTile?.onFiles(files);
    }
  };

  if (items.length === 0 && !addTile) {
    return null;
  }

  return (
    <ul ref={strip} className="aic-media-strip" aria-label="Attached media">
      {items.map((item, index) => (
        <li
          key={item.localId}
          data-photo={item.kind === 'image' && item.status !== 'failed'}
          draggable={!!onMove && items.length > 1}
          onDragStart={(e) => e.dataTransfer.setData('application/x-aic-tile', item.localId)}
          onDragOver={(e) => {
            if (onMove) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            move(e.dataTransfer.getData('application/x-aic-tile'), index);
          }}
          style={{ '--tone': 100 - item.progress + '%' } as React.CSSProperties}
          className={`aic-tile aic-tile-${item.status}`}
          aria-label={`${item.file.name}, ${
            item.status === 'uploading'
              ? `uploading ${item.progress}%`
              : item.status === 'failed'
                ? 'upload failed'
                : 'uploaded'
          }`}
        >
          {item.status === 'failed' ? (
            <div className="aic-tile-failed">
              <span className="fw-semibold">Upload failed</span>
              <span className="aic-tile-name text-truncate">{item.file.name}</span>
              {item.error ? <span className="visually-hidden">{item.error}</span> : null}
              <div className="d-flex gap-1">
                <button
                  type="button"
                  className="aic-tile-btn"
                  onClick={() => onRetry(item.localId)}
                >
                  Retry
                </button>
                <button
                  type="button"
                  className="aic-tile-btn aic-tile-btn-danger"
                  onClick={() => onRemove(item.localId)}
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <>
              <Preview item={item} />
              {onMove && items.length > 1 && item.status === 'done' && (
                <div className="tile-step">
                  <button
                    type="button"
                    disabled={!index}
                    onClick={() => move(item.localId, index - 1)}
                    aria-label={'Move ' + item.file.name + ' earlier'}
                  >
                    ←
                  </button>
                  <span>{index + 1}</span>
                  <button
                    type="button"
                    disabled={index === items.length - 1}
                    onClick={() => move(item.localId, index + 1)}
                    aria-label={'Move ' + item.file.name + ' later'}
                  >
                    →
                  </button>
                </div>
              )}
              {item.status === 'uploading' ? (
                <div className="aic-tile-progress">
                  <div className="d-flex justify-content-between align-items-center">
                    <span>{item.progress}%</span>
                    <button
                      type="button"
                      className="aic-tile-link"
                      onClick={() => onCancel(item.localId)}
                      aria-label={`Cancel upload of ${item.file.name}`}
                    >
                      Cancel
                    </button>
                  </div>
                  <div
                    className="aic-progress"
                    role="progressbar"
                    aria-label={`Uploading ${item.file.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.progress}
                  >
                    <span style={{ width: `${item.progress}%` }} />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="aic-tile-remove"
                  onClick={() => onRemove(item.localId)}
                  aria-label={`Remove ${item.file.name}`}
                >
                  <CloseIcon size={10} strokeWidth={3} />
                </button>
              )}
            </>
          )}
        </li>
      ))}

      {addTile ? (
        <li className="aic-tile aic-tile-add-wrapper">
          <button
            type="button"
            className={`aic-tile-add ${dragging ? 'is-dragging' : ''}`.trim()}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <PlusIcon size={20} />
            <span className="fw-semibold">{addTile.label}</span>
            <span className="aic-tile-hint">or drop here</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            className="visually-hidden"
            accept={addTile.accept}
            multiple={addTile.multiple}
            onChange={handleInput}
            aria-label={addTile.label}
            tabIndex={-1}
          />
        </li>
      ) : null}
    </ul>
  );
}

/** Published media in edit mode: shown, not changeable. */
export function LockedMediaStrip({ media }: { media: MediaResponse[] }) {
  if (media.length === 0) {
    return null;
  }
  const label =
    media[0]?.kind === 'video'
      ? '1 video'
      : `${media.length} image${media.length === 1 ? '' : 's'}`;
  return (
    <div className="d-flex flex-column gap-2">
      <div className="aic-locked-note">
        <LockIcon size={13} strokeWidth={2.5} />
        {label} · can&apos;t be changed after posting
      </div>
      <ul className="aic-media-strip is-locked" aria-label="Published media">
        {media.map((item, index) => (
          <li key={item.id} className="aic-tile aic-tile-done">
            {item.kind === 'video' ? (
              <div className="aic-tile-video">
                <VideoIcon size={22} />
                <span>{formatBytes(item.size_bytes)}</span>
              </div>
            ) : (
              <img src={item.url} alt={`Published image ${index + 1}`} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
